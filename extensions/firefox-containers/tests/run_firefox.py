#!/usr/bin/env python3
"""Real Firefox container checks in one explicitly owned, disposable profile.

Requires the qualified official Firefox/GeckoDriver/Selenium toolchain. All page
traffic is loopback; a non-forwarding proxy refuses external HTTP/HTTPS. No
extension cookie APIs, host permissions, user profiles, or weakened TLS prefs.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import http.cookies
import http.server
import json
import os
from pathlib import Path
import re
import subprocess
import threading
import time
import traceback
import urllib.parse
import uuid

import selenium
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

EXTENSION = Path(__file__).resolve().parents[1]
ADDON_ID = 'wut-containers-prototype@example.invalid'
KEYS = ('cookie', 'local', 'indexed', 'cache', 'serviceWorker')
SECURITY = {
    'xpinstall.signatures.required': True,
    'fission.autostart': True,
    'fission.webContentIsolationStrategy': 1,
    'security.fileuri.strict_origin_policy': True,
}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--toolchain', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    toolchain = json.loads(args.toolchain.read_text())
    if toolchain.get('status') != 'passed':
        raise SystemExit('Toolchain qualification must be passed.')
    qualification = json.loads(Path(toolchain['report']).read_text())
    if qualification.get('status') != 'passed':
        raise SystemExit('Referenced qualification report must be passed.')
    firefox = Path(toolchain['firefox_path']).resolve()
    gecko = Path(toolchain['geckodriver_path']).resolve()
    if not firefox.is_file() or not gecko.is_file():
        raise SystemExit('Qualified executables are missing.')
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    profile = output / 'disposable-profile'
    profile.mkdir()
    run_id = 'containers-' + uuid.uuid4().hex
    report = {
        'runId': run_id, 'startedUtc': now(), 'status': 'running',
        'method': 'Official Firefox through Selenium WebDriver; actual unsigned temporary extension and ordinary loopback tabs.',
        'scope': 'Owned same-origin synthetic data only; no external website, game, account, or user profile.',
        'toolchainQualification': str(args.toolchain.resolve()),
        'toolchainQualificationSha256': hashlib.sha256(args.toolchain.read_bytes()).hexdigest(),
        'seleniumVersion': selenium.__version__,
        'firefoxExecutable': str(firefox),
        'geckodriverVersion': subprocess.check_output([str(gecko), '--version'], text=True).strip(),
        'requestedSecurityPreferences': SECURITY,
        'acceptInsecureCertsRequested': False,
        'testOnlySystemAccess': {'enabled': True, 'geckodriverArgument': '--allow-system-access',
            'reason': 'Firefox153+ requires this explicit opt-in to automate our own moz-extension manager page.',
            'scope': 'New owned profile and process only; exact owned extension URL and loopback fixture. No browser account or credential stores.',
            'limitation': 'This development instrumentation can access privileged contexts; it is not a product permission or a user-browser configuration.'},
        'profilePath': str(profile),
        'externalTrafficPolicy': 'Only loopback bypasses an HTTP/HTTPS proxy which refuses every request without forwarding.',
        'fixtureTransport': 'HTTP loopback secure context; no HTTPS or certificate-validation claim.',
        'sourceSha256': {}, 'assertions': [], 'phases': {}, 'processes': [],
        'limitations': ['Developer-loaded temporary add-on, not a signed or store-published package.',
                       'Container storage separation does not provide separate IP addresses or browser fingerprints.',
                       'The extension remembers only entered launch addresses, not the last address reached by navigation.',
                       'No container deletion, crash recovery, resource benchmarks, or public-site compatibility test.'],
    }
    for path in sorted(EXTENSION.rglob('*')):
        if path.is_file() and path.suffix in ('.json', '.js', '.html', '.css', '.py') and '__pycache__' not in path.parts and 'evidence' not in path.relative_to(EXTENSION).parts:
            report['sourceSha256'][path.relative_to(EXTENSION).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    requests, refused, auth_events = [], [], []
    tokens = {}
    token_lock = threading.Lock()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def reply(self, status, body, content_type='application/json', cookie=None):
            encoded = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(encoded)))
            self.send_header('Cache-Control', 'no-store')
            if cookie:
                self.send_header('Set-Cookie', cookie)
            self.end_headers()
            self.wfile.write(encoded)

        def handle_request(self):
            path = urllib.parse.urlsplit(self.path).path
            requests.append({'method': self.command, 'path': path})
            if path.startswith('/test/profiles/api/'):
                operation = path.rsplit('/', 1)[1]
                cookie = http.cookies.SimpleCookie()
                cookie.load(self.headers.get('Cookie', ''))
                token = cookie.get('wut-synthetic-session')
                token = token.value if token else None
                with token_lock:
                    account = tokens.get(token)
                    if operation == 'login' and self.command == 'POST':
                        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))))
                        account = body.get('account', '')
                        if not account.startswith(run_id) or len(account) > 160:
                            return self.reply(400, {'error': 'owned_account_required'})
                        token = uuid.uuid4().hex
                        tokens[token] = account
                        auth_events.append({'operation': operation, 'account': account, 'accepted': True})
                        return self.reply(200, {'authenticated': True, 'account': account}, cookie=
                            f'wut-synthetic-session={token}; HttpOnly; SameSite=Lax; Path=/test/profiles/; Max-Age=86400')
                    if operation == 'whoami' and self.command == 'GET':
                        auth_events.append({'operation': operation, 'account': account, 'accepted': account is not None})
                        return self.reply(200 if account else 401, {'authenticated': bool(account), 'account': account})
                    if operation == 'logout' and self.command == 'POST':
                        revoked = tokens.pop(token, None) is not None
                        auth_events.append({'operation': operation, 'account': account, 'accepted': revoked, 'serverRevoked': revoked})
                        return self.reply(200, {'authenticated': False, 'account': None, 'serverRevoked': revoked}, cookie=
                            'wut-synthetic-session=; HttpOnly; SameSite=Lax; Path=/test/profiles/; Max-Age=0')
                return self.reply(404, {'error': 'unknown_operation'})
            filename = path.removeprefix('/test/profiles/')
            if self.command == 'GET' and path.startswith('/test/profiles/') and filename in ('index.html', 'fixture.js', 'sw.js', 'probe.json'):
                types = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json'}
                file = EXTENSION / 'tests' / 'fixture' / filename
                return self.reply(200, file.read_bytes(), types[file.suffix])
            return self.reply(404, {'error': 'owned_fixture_path_required'})

        do_GET = handle_request
        do_POST = handle_request

    class DenyExternalProxy(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def reject(self):
            parsed = urllib.parse.urlsplit(self.path)
            refused.append({'method': self.command, 'targetHost': parsed.hostname or self.path.split('/')[0]})
            self.send_response(403)
            self.end_headers()

        do_GET = reject
        do_POST = reject
        do_CONNECT = reject

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    proxy = http.server.ThreadingHTTPServer(('127.0.0.1', 0), DenyExternalProxy)
    for listener in (server, proxy):
        threading.Thread(target=listener.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    fixture_url = origin + '/test/profiles/index.html'
    report['fixtureOrigin'] = origin
    report['fixtureUrl'] = fixture_url
    driver = None
    manager = None
    manager_url = None
    saved_rows = []
    checks = report['assertions']

    def check(name, actual, expected=True):
        passed = actual == expected
        checks.append({'name': name, 'actual': actual, 'expected': expected, 'passed': passed})
        if not passed:
            raise AssertionError(f'{name}: expected {expected!r}, observed {actual!r}')

    def checkpoint():
        (output / 'report.json').write_text(json.dumps(report, indent=2) + '\n')

    def guard_security(process_number):
        observed = {}
        for filename in ('user.js', 'prefs.js'):
            path = profile / filename
            values = {}
            if path.exists():
                for line in path.read_text().splitlines():
                    match = re.fullmatch(r'user_pref\("([^"\\]+)", (.+)\);', line)
                    if match and (match[1] in SECURITY or match[1].startswith('fission.')):
                        values[match[1]] = json.loads(match[2])
            observed[filename] = values
            if 'fission.webContentIsolationStrategy' in values:
                check(f'process{process_number}/{filename}/site-isolation-enabled', values['fission.webContentIsolationStrategy'] != 0)
            if 'fission.autostart.session' in values:
                check(f'process{process_number}/{filename}/fission-active', values['fission.autostart.session'])
        for key, value in SECURITY.items():
            check(f'process{process_number}/user.js/{key}', observed['user.js'].get(key), value)
            if key in observed['prefs.js']:
                check(f'process{process_number}/prefs.js/{key}', observed['prefs.js'][key], value)
        return observed

    def launch(process_number):
        nonlocal driver, manager, manager_url
        options = Options()
        options.binary_location = str(firefox)
        options.add_argument('-headless')
        options.add_argument('-profile')
        options.add_argument(str(profile))
        options.accept_insecure_certs = False
        for key, value in SECURITY.items():
            options.set_preference(key, value)
        for key, value in {
            'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1',
            'network.proxy.http_port': proxy.server_port, 'network.proxy.ssl': '127.0.0.1',
            'network.proxy.ssl_port': proxy.server_port, 'network.proxy.no_proxies_on': 'localhost,127.0.0.1,::1',
        }.items():
            options.set_preference(key, value)
        environment = os.environ.copy()
        environment['NO_PROXY'] = environment['no_proxy'] = 'localhost,127.0.0.1,::1'
        os.environ['NO_PROXY'] = os.environ['no_proxy'] = environment['NO_PROXY']
        service = Service(executable_path=str(gecko), service_args=['--allow-system-access'],
            log_output=str(output / f'geckodriver-{process_number}.log'), env=environment)
        driver = webdriver.Firefox(service=service, options=options)
        driver.set_page_load_timeout(20)
        driver.set_script_timeout(25)
        driver.set_window_size(1240, 1000)
        caps = driver.capabilities
        check(f'process{process_number}/same-owned-profile', Path(caps['moz:profile']).resolve(), profile)
        # Paths in assertion JSON must remain serializable.
        checks[-1]['actual'], checks[-1]['expected'] = str(checks[-1]['actual']), str(checks[-1]['expected'])
        check(f'process{process_number}/certificate-checking-enabled', caps['acceptInsecureCerts'], False)
        check(f'process{process_number}/qualified-firefox-version', caps['browserVersion'], toolchain['firefox_version'])
        preferences = guard_security(process_number)
        extension = driver.install_web_extension(str(EXTENSION), permanent=False)
        check(f'process{process_number}/temporary-addon-id', extension.id, ADDON_ID)

        def find_manager(_driver):
            for handle in driver.window_handles:
                driver.switch_to.window(handle)
                if driver.current_url.startswith('moz-extension://') and driver.current_url.endswith('/manager.html'):
                    return handle
            return False

        manager = WebDriverWait(driver, 20).until(find_manager)
        manager_url = driver.current_url
        check(f'process{process_number}/owned-extension-page', driver.execute_script('return browser.runtime.id'), ADDON_ID)
        WebDriverWait(driver, 20).until(lambda d: d.execute_script("return document.documentElement.dataset.ready==='true'"))
        report['processes'].append({'number': process_number, 'capabilities': caps, 'securityPreferences': preferences,
            'temporaryExtensionId': extension.id, 'profileRetainedAcrossQuit': process_number > 1})
        checkpoint()

    def go_manager():
        driver.switch_to.window(manager)
        if driver.current_url != manager_url:
            raise AssertionError('The manager handle left the exact owned extension URL.')

    def message(action, **kwargs):
        go_manager()
        result = driver.execute_async_script('''const done=arguments[arguments.length-1];
          browser.runtime.sendMessage(arguments[0]).then(done,e=>done({ok:false,error:String(e)}));''', {'action': action, **kwargs})
        if not result.get('ok'):
            raise AssertionError(f'Extension {action} failed: {result}')
        return result['value']

    def fixture(handle, method, *arguments):
        driver.switch_to.window(handle)
        WebDriverWait(driver, 15).until(lambda d: d.execute_script('return window.profileFixtureReady===true'))
        check('fixture/exact-owned-origin', driver.execute_script('return location.origin'), origin)
        result = driver.execute_async_script('''const done=arguments[arguments.length-1];
          const method=arguments[0], values=Array.from(arguments).slice(1,-1);
          Promise.resolve(profileFixture[method](...values)).then(value=>done({ok:true,value}),error=>done({ok:false,error:String(error)}));''', method, *arguments)
        if not result.get('ok'):
            raise AssertionError(f'Fixture {method} failed: {result}')
        return result['value']

    def verify_read(label, observed, marker):
        for key in KEYS:
            check(f'{label}/{key}-key-present', key in observed)
            check(f'{label}/{key}', observed[key], marker)
        worker = observed['worker']
        if marker is None:
            check(f'{label}/worker-absent', worker['registered'], False)
        else:
            for key in ('registered', 'controlling', 'fetchHandled'):
                check(f'{label}/worker-{key}', worker[key])
            check(f'{label}/worker-nonce', bool(worker['challenge']) and worker['challenge'] == worker['replyChallenge'])
            check(f'{label}/worker-indexed', worker['indexedMarker'], marker)
            check(f'{label}/worker-cache', worker['cacheMarker'], marker)
            check(f'{label}/worker-scope', worker['scope'], origin + '/test/profiles/')
            check(f'{label}/worker-script', worker['scriptUrl'], origin + '/test/profiles/sw.js')

    def new_handle(previous):
        return WebDriverWait(driver, 15).until(lambda d: next(iter(set(d.window_handles) - previous), False))

    def ui_create(name, url):
        go_manager()
        before = set(driver.window_handles)
        for field, value in (('session-name', name), ('session-url', url)):
            element = driver.find_element(By.ID, field)
            element.clear()
            element.send_keys(value)
        driver.find_element(By.CSS_SELECTOR, '#create-form button[type=submit]').click()
        handle = new_handle(before)
        go_manager()
        WebDriverWait(driver, 15).until(lambda d: d.execute_script("return document.documentElement.dataset.busy==='false'"))
        state = message('snapshot')
        row = next(row for row in state['sessions'] if row['name'] == name)
        check(name + '/native-container-id', row['cookieStoreId'].startswith('firefox-container-'))
        return row, handle

    def open_row(row, action='reopen'):
        before = set(driver.window_handles)
        answer = message(action, recordId=row['recordId'])
        check(action + '/exact-container-id', answer['cookieStoreId'], row['cookieStoreId'])
        handle = new_handle(before) if answer['created'] else None
        return answer, handle

    def native_create_control(name, container):
        go_manager()
        before = set(driver.window_handles)
        result = driver.execute_async_script('''const done=arguments[arguments.length-1];
          (async()=>{let identity=null;
            if(arguments[0]) {const c=await browser.contextualIdentities.getSupportedColors(); const i=await browser.contextualIdentities.getSupportedIcons();
              identity=await browser.contextualIdentities.create({name:arguments[1],color:c[0].color,icon:i[0].icon});}
            const tab=await browser.tabs.create({url:arguments[2],...(identity?{cookieStoreId:identity.cookieStoreId}:{})});
            return {identity,tabId:tab.id,cookieStoreId:tab.cookieStoreId};})().then(value=>done({ok:true,value}),e=>done({ok:false,error:String(e)}));''',
            container, name, fixture_url + '?control=' + urllib.parse.quote(name))
        check(name + '/control-created', result.get('ok'))
        return result['value'], new_handle(before)

    try:
        manifest = json.loads((EXTENSION / 'manifest.json').read_text())
        check('manifest/minimal-permissions', sorted(manifest['permissions']), ['contextualIdentities', 'cookies', 'storage'])
        check('manifest/no-content-scripts', 'content_scripts' not in manifest)
        check('manifest/no-host-permissions', 'host_permissions' not in manifest)
        launch(1)
        state = message('snapshot')
        check('fresh-registry-empty', state['sessions'], [])
        check('dynamic-colors-returned', len(state['capabilities']['colors']) > 0)
        check('dynamic-icons-returned', len(state['capabilities']['icons']) > 0)
        report['capabilities'] = state['capabilities']
        default_native, default_handle = native_create_control('Default-control', False)
        external_native, external_handle = native_create_control('Unmanaged-owned-control', True)
        controls = []
        for name, native, handle in [('default', default_native, default_handle), ('unmanaged', external_native, external_handle)]:
            marker = run_id + '-' + name
            read = fixture(handle, 'seed', marker)
            verify_read(name + '/seed', read, marker)
            account = run_id + '-' + name + '-account'
            check(name + '/login', fixture(handle, 'login', account)['account'], account)
            controls.append({'name': name, 'native': native, 'handle': handle, 'marker': marker, 'account': account, 'documentId': read['documentId']})
        report['phases']['controlsSeeded'] = {'status': 'passed', 'controls': controls}
        matrix = []
        counts = (2, 4, 8, 16)
        for count in counts:
            rows = []
            for index in range(count):
                label = f'{count}-container-{index + 1}'
                row, handle = ui_create(label, fixture_url + '?case=' + label)
                before = fixture(handle, 'read')
                verify_read(label + '/blank', before, None)
                marker = run_id + '-' + label
                read = fixture(handle, 'seed', marker)
                fixture(handle, 'setSession', 'tab-' + marker)
                verify_read(label + '/seed', read, marker)
                row.update(handle=handle, marker=marker, documentId=read['documentId'])
                rows.append(row)
            check(f'matrix-{count}/unique-native-containers', len({row['cookieStoreId'] for row in rows}), count)
            observations = []
            for row in rows:
                read = fixture(row['handle'], 'read')
                verify_read(row['name'] + '/after-all-seeds', read, row['marker'])
                check(row['name'] + '/same-document', read['documentId'], row['documentId'])
                check(row['name'] + '/tab-session', read['session'], 'tab-' + row['marker'])
                observations.append({'recordId': row['recordId'], 'cookieStoreId': row['cookieStoreId'], 'marker': row['marker'], 'readback': read})
            matrix.append({'count': count, 'status': 'passed', 'observations': observations})
            saved_rows.extend(rows)
            if count < counts[-1]:
                for row in rows:
                    message('close', recordId=row['recordId'])
            report['phases']['matrix'] = {'status': 'passed' if count == counts[-1] else 'running', 'samples': matrix, 'createMethod': 'Native WebDriver clicks on the extension form.'}
            checkpoint()
        a, b = rows[:2]
        account_a, account_b = run_id + '-account-A', run_id + '-account-B'
        check('auth/A-login', fixture(a['handle'], 'login', account_a)['account'], account_a)
        check('auth/B-login', fixture(b['handle'], 'login', account_b)['account'], account_b)
        shared_answer, shared_handle = open_row(a, 'openShared')
        shared_read = fixture(shared_handle, 'read')
        verify_read('explicit-shared-A', shared_read, a['marker'])
        check('explicit-shared-A/new-tab-session-empty', shared_read['session'], None)
        check('explicit-shared-A/auth', fixture(shared_handle, 'whoami')['account'], account_a)
        fixture(shared_handle, 'setSession', run_id + '-shared-tab-session')
        check('explicit-shared-A/opener-session-unchanged', fixture(a['handle'], 'read')['session'], 'tab-' + a['marker'])
        go_manager()
        driver.find_element(By.ID, 'refresh').click()
        WebDriverWait(driver, 10).until(lambda d: d.execute_script("return document.documentElement.dataset.busy==='false'"))
        card = driver.find_element(By.CSS_SELECTOR, f'[data-record-id="{a["recordId"]}"]')
        name_input = card.find_element(By.CSS_SELECTOR, '.rename input')
        name_input.clear()
        name_input.send_keys('Retained owned account A')
        card.find_element(By.CSS_SELECTOR, '[data-action=rename]').click()
        WebDriverWait(driver, 10).until(lambda d: d.execute_script("return document.documentElement.dataset.busy==='false'"))
        a['name'] = 'Retained owned account A'
        renamed = next(row for row in message('snapshot')['sessions'] if row['recordId'] == a['recordId'])
        check('rename/metadata', renamed['name'], a['name'])
        check('rename/native-name', renamed['nativeName'], a['name'])
        live_reopen, _ = open_row(a)
        check('reopen/existing-tab-selected', live_reopen['created'], False)
        logout = fixture(a['handle'], 'logout')
        check('logout/A-token-revoked-on-server', logout['serverRevoked'])
        check('logout/A-unauthenticated', fixture(a['handle'], 'whoami')['httpStatus'], 401)
        check('logout/shared-A-unauthenticated', fixture(shared_handle, 'whoami')['httpStatus'], 401)
        check('logout/B-still-authenticated', fixture(b['handle'], 'whoami')['account'], account_b)
        for control in controls:
            check('logout/' + control['name'] + '-still-authenticated', fixture(control['handle'], 'whoami')['account'], control['account'])
            verify_read('unaffected/' + control['name'], fixture(control['handle'], 'read'), control['marker'])
        check('logout/default-token-revoked', fixture(default_handle, 'logout')['serverRevoked'])
        check('logout/default-does-not-logout-B', fixture(b['handle'], 'whoami')['account'], account_b)
        check('logout/default-does-not-logout-unmanaged', fixture(external_handle, 'whoami')['account'], controls[1]['account'])
        report['phases']['syntheticAuth'] = {'status': 'passed', 'sharedCookieStoreId': a['cookieStoreId'],
            'independentCookieStoreId': b['cookieStoreId'], 'defaultCookieStoreId': default_native['cookieStoreId'],
            'unmanagedCookieStoreId': external_native['cookieStoreId'], 'serverRevokedA': True,
            'sameContainerSiblingLogout': True, 'independentAndDefaultUnaffected': True, 'defaultLogoutScoped': True,
            'httpOnlyAuthenticationCookieHiddenFromDocument': fixture(b['handle'], 'whoami')['httpOnlyCookieHiddenFromDocument']}
        b_before = fixture(b['handle'], 'read')
        closed = message('close', recordId=a['recordId'])
        check('close/two-A-tabs', closed['closedTabs'], 2)
        check('close/native-container-retained', closed['containerRetained'])
        _, reopened = open_row(a)
        a['handle'] = reopened
        a_restored = fixture(reopened, 'read')
        verify_read('close-reopen/A', a_restored, a['marker'])
        check('close-reopen/new-document', a_restored['documentId'] != a['documentId'])
        check('close-reopen/new-sessionStorage', a_restored['session'], None)
        check('close-reopen/no-auth-resurrection', fixture(reopened, 'whoami')['httpStatus'], 401)
        b_after = fixture(b['handle'], 'read')
        verify_read('close-reopen/B-unaffected', b_after, b['marker'])
        check('close-reopen/B-document-retained', b_after['documentId'], b_before['documentId'])
        a['documentId'] = a_restored['documentId']
        report['phases']['retainedLifecycle'] = {'status': 'passed', 'rename': renamed, 'closedTabs': 2,
            'reopenedReadback': a_restored, 'sameContainerId': True, 'newDocumentAndSession': True, 'otherDocumentUnchanged': True}
        go_manager()
        unrelated = driver.execute_async_script('''const done=arguments[arguments.length-1];
          browser.runtime.sendMessage({action:'close',recordId:arguments[0]}).then(done);''', external_native['cookieStoreId'])
        check('unmanaged-id/refused', unrelated['ok'], False)
        check('unmanaged-id/tab-survives', external_handle in driver.window_handles)
        bad_urls = []
        before_count = len(message('snapshot')['sessions'])
        for url in ('javascript:alert(1)', 'file:///tmp/owned', 'data:text/plain,owned', 'https://user:secret@example.invalid/'):
            go_manager()
            answer = driver.execute_async_script('''const done=arguments[arguments.length-1];
              browser.runtime.sendMessage({action:'create',name:'Invalid URL',url:arguments[0]}).then(done);''', url)
            check('invalid-url/' + url.split(':')[0], answer['ok'], False)
            bad_urls.append({'scheme': url.split(':')[0], 'refused': True})
        check('invalid-url/no-container-created', len(message('snapshot')['sessions']), before_count)
        # Deliberately malformed owned metadata must fail before a tab mutation.
        # This touches only this disposable extension's key and restores it even
        # if an assertion fails. It never inspects a browser credential store.
        go_manager()
        original_registry = driver.execute_async_script('''const done=arguments[arguments.length-1];
          browser.storage.local.get('wutOwnedContainersV1').then(done);''')
        malformed_guards = []
        for kind in ('duplicate-record-id', 'empty-record-id'):
            corrupt = json.loads(json.dumps(original_registry))
            entries = corrupt['wutOwnedContainersV1']['records']
            if kind == 'duplicate-record-id':
                entries[-1]['recordId'] = entries[-2]['recordId']
                target_id = entries[-2]['recordId']
            else:
                entries[-1]['recordId'] = ''
                target_id = ''
            handles_before = sorted(driver.window_handles)
            try:
                driver.execute_async_script('''const done=arguments[arguments.length-1];
                  browser.storage.local.set(arguments[0]).then(()=>done(true));''', corrupt)
                answer = driver.execute_async_script('''const done=arguments[arguments.length-1];
                  browser.runtime.sendMessage({action:'close',recordId:arguments[0]}).then(done);''', target_id)
                check('malformed-registry/' + kind + '/refused', answer['ok'], False)
                check('malformed-registry/' + kind + '/explicit-registry-error', 'registry is invalid' in answer['error'])
                check('malformed-registry/' + kind + '/no-tab-change', sorted(driver.window_handles), handles_before)
                malformed_guards.append({'case': kind, 'status': 'passed', 'noTabsChanged': True})
            finally:
                driver.execute_async_script('''const done=arguments[arguments.length-1];
                  browser.storage.local.set(arguments[0]).then(()=>done(true));''', original_registry)
        check('malformed-registry/restored-record-count', len(message('snapshot')['sessions']), before_count)
        report['phases']['ownershipAndInputGuards'] = {'status': 'passed', 'unmanagedIdRefused': True,
            'invalidAddresses': bad_urls, 'malformedRegistry': malformed_guards}
        go_manager()
        driver.find_element(By.ID, 'refresh').click()
        WebDriverWait(driver, 10).until(lambda d: d.execute_script("return document.documentElement.dataset.busy==='false'"))
        driver.save_screenshot(str(output / 'manager.png'))
        driver.switch_to.window(a['handle'])
        driver.execute_script('document.getElementById("result").textContent=JSON.stringify(arguments[0],null,2)', a_restored)
        driver.save_screenshot(str(output / 'owned-fixture.png'))
        for row in saved_rows:
            message('close', recordId=row['recordId'])
        before_restart = message('snapshot')
        check('before-restart/retained-containers', len(before_restart['sessions']), sum(counts))
        for control in controls:
            driver.switch_to.window(control['handle'])
            driver.close()
        go_manager()
        first_pid = driver.capabilities.get('moz:processID')
        driver.quit()
        driver = None
        check('restart/owned-profile-retained', profile.is_dir())
        checkpoint()
        launch(2)
        check('restart/new-firefox-process', driver.capabilities.get('moz:processID') != first_pid)
        after_restart = message('snapshot')
        def registry(rows):
            return sorted((row['recordId'], row['cookieStoreId'], row['name'], row['url']) for row in rows)
        check('restart/exact-owned-registry', registry(after_restart['sessions']), registry(before_restart['sessions']))
        restart_reads = []
        for row in rows:
            _, handle = open_row(row)
            read = fixture(handle, 'read')
            verify_read('restart/' + row['name'], read, row['marker'])
            check('restart/' + row['name'] + '/new-session', read['session'], None)
            restart_reads.append({'recordId': row['recordId'], 'cookieStoreId': row['cookieStoreId'], 'readback': read})
            row['handle'] = handle
        check('restart/B-server-session-persists', fixture(b['handle'], 'whoami')['account'], account_b)
        check('restart/A-remains-logged-out', fixture(a['handle'], 'whoami')['httpStatus'], 401)
        report['phases']['restart'] = {'status': 'passed', 'exactRegistryEntries': len(after_restart['sessions']),
            'readOnlyEightProfileReadbacks': restart_reads, 'sameOwnedProfile': True, 'newFirefoxProcess': True,
            'temporaryAddonReinstalledWithSameId': True, 'noReseedingAfterRestart': True,
            'limitation': 'Temporary developer add-on must be loaded again after Firefox restarts. This does not prove persistent signed-extension installation.'}
        go_manager()
        driver.find_element(By.ID, 'refresh').click()
        WebDriverWait(driver, 10).until(lambda d: d.execute_script("return document.documentElement.dataset.busy==='false'"))
        driver.save_screenshot(str(output / 'manager-after-restart.png'))
        report['status'] = 'passed'
    except Exception:
        report['status'] = 'failed'
        report['error'] = traceback.format_exc()
        if driver is not None:
            try:
                report['failureUrl'] = driver.current_url
                driver.save_screenshot(str(output / 'failure.png'))
            except Exception as capture_error:
                report['failureCaptureError'] = str(capture_error)
    finally:
        if driver is not None:
            try:
                driver.quit()
            except Exception as quit_error:
                report['quitError'] = str(quit_error)
        for listener in (server, proxy):
            listener.shutdown()
            listener.server_close()
        report['finishedUtc'] = now()
        report['ownedRequests'] = requests
        report['authServerEvents'] = auth_events
        report['externalRequestsRefusedWithoutForwarding'] = refused
        report['assertionCount'] = len(checks)
        report['passedAssertionCount'] = sum(row['passed'] for row in checks)
        checkpoint()
        print(json.dumps({'status': report['status'], 'report': str(output / 'report.json'),
            'assertions': len(checks), 'passed': report['passedAssertionCount'], 'error': report.get('error')}, indent=2), flush=True)
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
