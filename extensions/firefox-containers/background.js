'use strict';

// No host permissions, content scripts, cookie reads, or browsing-history reads.
// Only IDs returned by this extension's create operation enter this registry.
const STORAGE_KEY = 'wutOwnedContainersV1';
const managerUrl = browser.runtime.getURL('manager.html');
let serial = Promise.resolve();

function checkedUrl(value) {
  const url = new URL(String(value).trim());
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Enter an HTTP or HTTPS address without embedded credentials.');
  }
  return url.href;
}

function checkedName(value) {
  const name = String(value || '').trim();
  if (!name || name.length > 80) throw new Error('Use a session name between 1 and 80 characters.');
  return name;
}

async function readRecords() {
  const stored = (await browser.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  if (stored === undefined) return [];
  if (stored.version !== 1 || !Array.isArray(stored.records) || stored.records.some(row =>
    !row || typeof row.recordId !== 'string' || !row.recordId.trim() ||
    !/^firefox-container-[1-9][0-9]*$/.test(row.cookieStoreId) ||
    typeof row.name !== 'string' || typeof row.url !== 'string') ||
    new Set(stored.records.map(row => row.recordId)).size !== stored.records.length ||
    new Set(stored.records.map(row => row.cookieStoreId)).size !== stored.records.length) {
    throw new Error('The owned-session registry is invalid. No container was changed.');
  }
  return stored.records;
}

function writeRecords(records) {
  return browser.storage.local.set({[STORAGE_KEY]: {version: 1, records}});
}

async function capabilities() {
  if (typeof browser.contextualIdentities?.getSupportedColors !== 'function' ||
      typeof browser.contextualIdentities?.getSupportedIcons !== 'function') {
    throw new Error('This prototype needs Firefox 153 or later with Containers enabled.');
  }
  const [colors, icons] = await Promise.all([
    browser.contextualIdentities.getSupportedColors(),
    browser.contextualIdentities.getSupportedIcons(),
  ]);
  if (!colors.length || !icons.length) throw new Error('Firefox returned no available container colors or icons.');
  return {colors, icons};
}

async function ownedRecord(records, recordId) {
  const record = records.find(row => row.recordId === recordId);
  if (!record) throw new Error('This session is not in this extension’s owned registry.');
  let identity;
  try { identity = await browser.contextualIdentities.get(record.cookieStoreId); }
  catch (_) { throw new Error('This container is unavailable. Re-enable Containers or check Firefox settings.'); }
  if (!identity || identity.cookieStoreId !== record.cookieStoreId) throw new Error('The retained container is missing.');
  return record;
}

async function ownedTabs(record) {
  const tabs = await browser.tabs.query({cookieStoreId: record.cookieStoreId});
  if (tabs.some(tab => tab.cookieStoreId !== record.cookieStoreId || !Number.isInteger(tab.id))) {
    throw new Error('Firefox returned an unexpected tab identity. No tabs were changed.');
  }
  return tabs;
}

async function snapshot() {
  const available = await capabilities();
  const records = await readRecords();
  const sessions = [];
  for (const record of records) {
    try {
      const identity = await browser.contextualIdentities.get(record.cookieStoreId);
      if (!identity || identity.cookieStoreId !== record.cookieStoreId) throw new Error('Container mismatch');
      const tabs = await ownedTabs(record);
      sessions.push({...record, available: true, nativeName: identity.name,
        colorCode: identity.colorCode, openTabs: tabs.length});
    } catch (_) {
      sessions.push({...record, available: false, openTabs: null});
    }
  }
  return {version: 1, capabilities: available, sessions};
}

function verifiedTab(tab, record) {
  if (!Number.isInteger(tab?.id) || tab.cookieStoreId !== record.cookieStoreId || tab.incognito) {
    throw new Error('Firefox did not attach the requested container. Navigation stopped.');
  }
  return tab;
}

// Never send the website URL to Firefox until the blank tab is in the requested store.
async function openOwned(record) {
  const url = checkedUrl(record.url);
  const tab = await browser.tabs.create({url: 'about:blank', cookieStoreId: record.cookieStoreId});
  try {
    verifiedTab(tab, record);
    return verifiedTab(await browser.tabs.update(tab.id, {url}), record);
  } catch (error) {
    if (Number.isInteger(tab?.id)) await browser.tabs.remove(tab.id).catch(() => {});
    throw error;
  }
}

async function perform(message) {
  if (message.action === 'snapshot') return snapshot();
  const records = await readRecords();
  if (message.action === 'create') {
    const url = checkedUrl(message.url);
    const name = checkedName(message.name);
    const {colors, icons} = await capabilities();
    const identity = await browser.contextualIdentities.create({
      name, color: colors[records.length % colors.length].color,
      icon: icons[records.length % icons.length].icon,
    });
    if (!/^firefox-container-[1-9][0-9]*$/.test(identity?.cookieStoreId) ||
        records.some(row => row.cookieStoreId === identity.cookieStoreId)) {
      throw new Error('Firefox did not return a new container. No tab was opened.');
    }
    const record = {recordId: crypto.randomUUID(), cookieStoreId: identity.cookieStoreId,
      name, url, color: identity.color, icon: identity.icon,
      createdAt: new Date().toISOString(), lastOpenedAt: null};
    records.push(record);
    try { await writeRecords(records); }
    catch (_) {
      throw new Error('Firefox created the container, but its record could not be saved. No tab was opened. Find the named container in Firefox settings.');
    }
    // Persist the exact identity before navigating. A tab failure retains it for retry.
    const tab = await openOwned(record);
    record.lastOpenedAt = new Date().toISOString();
    await writeRecords(records);
    return {record, tabId: tab.id, cookieStoreId: tab.cookieStoreId, created: true};
  }
  const record = await ownedRecord(records, message.recordId);
  if (message.action === 'rename') {
    const name = checkedName(message.name);
    await browser.contextualIdentities.update(record.cookieStoreId, {name});
    record.name = name;
    await writeRecords(records);
    return {record};
  }
  if (message.action === 'close') {
    const tabs = await ownedTabs(record);
    if (tabs.length) await browser.tabs.remove(tabs.map(tab => tab.id));
    return {record, closedTabs: tabs.length, containerRetained: true};
  }
  if (message.action === 'reopen' || message.action === 'openShared') {
    const tabs = message.action === 'reopen' ? await ownedTabs(record) : [];
    let tab;
    if (tabs.length) {
      tab = await browser.tabs.update((tabs.find(item => item.active) || tabs[0]).id, {active: true});
      verifiedTab(tab, record);
      await browser.windows.update(tab.windowId, {focused: true});
    } else {
      tab = await openOwned(record);
    }
    record.lastOpenedAt = new Date().toISOString();
    await writeRecords(records);
    return {record, tabId: tab.id, cookieStoreId: tab.cookieStoreId, created: tabs.length === 0};
  }
  throw new Error('Unknown session action.');
}

browser.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== browser.runtime.id || sender.url !== managerUrl || !message || typeof message.action !== 'string') {
    return Promise.resolve({ok: false, error: 'Only this extension’s manager can change its sessions.'});
  }
  const next = serial.then(() => perform(message)).then(
    value => ({ok: true, value}), error => ({ok: false, error: String(error.message || error)}));
  serial = next.then(() => undefined);
  return next;
});

browser.browserAction.onClicked.addListener(() => browser.tabs.create({url: managerUrl}));
browser.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') browser.tabs.create({url: managerUrl});
});
