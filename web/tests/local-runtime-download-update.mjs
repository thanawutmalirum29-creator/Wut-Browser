import { wait, appReady, shellStatus, shellReady, showLab, labReady, libraryRows, card, framePath } from './local-runtime-support.mjs';

// Existing actual f1 bytes are supplied by the caller, not synthesized by
// changing a version string. A second old page must retain its native objects.
export async function qualifyDownloadUpdate({ context, host, baseline, candidate, eq, check, observation }) {
  host.setBuild(baseline);const origin=host.origin,page=await context.newPage();
  await page.goto(origin);await appReady(page,'0.2.1');await shellReady(page,baseline.manifest.build);await page.reload();
  eq(await page.locator('#open-local-downloads').count(),0,'actual f1 baseline has no Download UI');
  const old=await context.newPage();await old.goto(origin);await appReady(old,'0.2.1');
  observation.begin('update-old-library','library',baseline);const lab=await showLab(old);await observation.complete(old);await lab.locator('#install-v1').click();await labReady(lab);
  await lab.locator('#new-label').fill('Before Download integration');await lab.locator('#create').click();await labReady(lab);
  const item=(await libraryRows(lab))[0];await card(lab,item.instanceId).locator('.note-input').fill('Retained actual f1 profile note');await card(lab,item.instanceId).locator('[data-action=saveNote]').click();await labReady(lab);
  const expected=await libraryRows(lab),oldDocument=await old.evaluateHandle(()=>document),labDocument=await lab.evaluateHandle(()=>document);
  await old.locator('[data-nav=home]').click();observation.begin('update-old-orbit','orbit',baseline);await old.locator('#open-owned-runtime').click();
  await wait(()=>old.frames().some(f=>framePath(f)==='/runtime/'),'actual old Orbit frame');const orbit=old.frames().find(f=>framePath(f)==='/runtime/');
  await orbit.locator('#add-game').click();await wait(async()=>(await orbit.locator('.game .status').innerText()).includes('65,536'),'old Orbit owned WASM');await orbit.locator('.pause-game').click();
  await observation.complete(old);const orbitDocument=await orbit.evaluateHandle(()=>document),orbitId=await orbit.locator('.game').getAttribute('data-instance'),workers=await orbit.evaluate(()=>__ownedWorkerObservations.map(({url,terminateCalls})=>({url,terminateCalls})));
  const requester=await page.evaluateHandle(()=>document);
  host.setBuild(candidate);await page.locator('[data-nav=settings]').click();await page.locator('#check-update').click();
  await wait(async()=>(await shellStatus(page,'waiting'))?.build===candidate.manifest.build,'candidate genuinely waiting');
  eq(await page.evaluate(original=>original===document,requester),true,'downloaded update never auto reloads');
  await page.locator('#update-banner [data-update]').click();await page.locator('[data-cancel]').click();
  eq((await shellStatus(page,'waiting')).build,candidate.manifest.build,'cancel keeps candidate waiting');
  await page.locator('#update-banner [data-update]').click();const navigation=page.waitForNavigation({waitUntil:'domcontentloaded'});await page.locator('#dialog-form button[type=submit]').click();await navigation;await shellReady(page,candidate.manifest.build);
  eq(await old.evaluate(original=>original===document,oldDocument),true,'old parent native Document retained');
  eq(await lab.evaluate(original=>original===document,labDocument),true,'old Lab native Document retained');
  eq(await orbit.evaluate(original=>original===document,orbitDocument),true,'old Orbit native Document retained');
  eq(await orbit.locator('.game').getAttribute('data-instance'),orbitId,'old Orbit actual instance retained');
  eq(await orbit.evaluate(()=>__ownedWorkerObservations.map(({url,terminateCalls})=>({url,terminateCalls}))),workers,'old Orbit Worker neither replaced nor terminated');
  observation.begin('update-new-library','library',candidate);const currentLab=await showLab(page);await observation.complete(page);eq(await libraryRows(currentLab),expected,'actual f1 definitions and profile notes retained after explicit update');
  eq(await page.locator('#local-downloads').count(),0,'new Download frame still requires separate opt-in after upgrade');
  const oldModule=baseline.files.find(f=>/^local-runtime\/[a-f0-9]{24}\/runtime-library\/main\.mjs$/.test(f.path));
  const fetched=await old.evaluate(async path=>{const r=await fetch('/'+path),b=await r.arrayBuffer();return{status:r.status,sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(v=>v.toString(16).padStart(2,'0')).join('')};},oldModule.path);
  eq(fetched,{status:200,sha256:oldModule.sha256},'exact prior-manifest module available for retained old Lab');
  check(candidate.manifest.build!==baseline.manifest.build,'actual build changed without fabricating product version');
  await observation.flush();await old.close();await page.close();
  return {status:'passed',baseline:baseline.manifest.build,candidate:candidate.manifest.build,explicitActivation:true,savedRows:expected,oldOrbitId:orbitId,oldModule:fetched,versionUnchangedForCandidate:true};
}
