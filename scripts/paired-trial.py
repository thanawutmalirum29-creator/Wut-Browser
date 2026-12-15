"""Two disposable AVDs only. Relay encrypted WUT2 packets on runner loopback."""
import hashlib
import json
import socket
import socketserver
import struct
import statistics
import subprocess as sp
import threading
import time
from pathlib import Path

A, B = 'emulator-5554', 'emulator-5556'
PACKAGE = 'dev.wut.browser'
TRIAL = PACKAGE + '.trial039'
TEST = PACKAGE + '.PairedTrialDeviceTest'
runner = PACKAGE + '.test/androidx.test.runner.AndroidJUnitRunner'
lag = 0
outage = False
times = []
tests = {}
results = {}

def adb(serial, *args, data=None):
    proc = sp.run(['adb','-s',serial,*args],input=data,capture_output=True,timeout=120)
    if proc.returncode:
        raise RuntimeError(f'{serial} {args[0]} exited {proc.returncode}')
    return proc.stdout

def send(device, key, contents=b'1'):
    cmd = f"run-as {PACKAGE} sh -c 'mkdir -p files && cat > files/paired-{key}'"
    adb(device,'shell','-T',cmd,data=contents)

def get(device, key):
    return adb(device,'exec-out','run-as',PACKAGE,'cat','files/paired-'+key)

def report(device):
    try:
        raw=get(device,'host' if device==A else 'receiver')
        return json.loads(raw)
    except (RuntimeError,ValueError):
        return {}

def done(device,timeout=12):
    proc=tests[device]
    out=proc.communicate(timeout=timeout)[0].decode('utf8','replace')
    if proc.returncode or 'OK (1 test)' not in out:
        # Never print a grant, APK log, host metadata or WebView contents.
        for line in out.splitlines():
            if 'PairedTrialDeviceTest.kt:' in line or 'FAILURES!!!' in line:
                print(line[:200],flush=True)
        raise RuntimeError('Instrumentation failed on '+device)
    print(device,'1 test passed',flush=True)

def wait_for(desc,fn,limit=45):
    stop=time.monotonic()+limit
    while time.monotonic()<stop:
        value=fn()
        if value: return value
        for dev,proc in tests.items():
            if proc.poll() is not None:
                done(dev)
                raise RuntimeError('Instrumentation ended early')
        time.sleep(.6)
    raise RuntimeError('Timeout waiting for '+desc)

def begin(serial,role):
    tests[serial]=sp.Popen(['adb','-s',serial,'shell','am','instrument','-w','-r',
                           '-e','class',TEST+'#'+role,runner],stdout=sp.PIPE,stderr=sp.STDOUT)

def packet(s,limit):
    def read(n):
        buf=bytearray()
        while len(buf)<n:
            chunk=s.recv(n-len(buf))
            if not chunk: raise EOFError
            buf.extend(chunk)
        return buf
    header=read(4)
    n=struct.unpack('>I',header)[0]
    if not 0<n<=limit: raise ValueError
    return header+read(n)

class Bridge(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.settimeout(25)
        if outage: return
        try:
            request=packet(self.request,128*1024)
            begin_at = time.monotonic()
            with socket.create_connection(('127.0.0.1',49638),timeout=25) as upstream:
                upstream.sendall(request)
                reply=packet(upstream,4*1024*1024)
                times.append((begin_at, time.monotonic(), len(reply)))
                time.sleep(lag)
                if not outage: self.request.sendall(reply)
        except (ValueError,EOFError,OSError):
            return

def sample(label,seconds=7,required=True):
    start=report(B)
    at=time.monotonic()
    readings = {}
    while time.monotonic() < at+seconds:
        time.sleep(.65)
        obs = report(B)
        if obs.get('samples'): readings[obs['samples']] = obs
    end=report(B)
    rate=(end.get('frames',0)-start.get('frames',0))/(time.monotonic()-at)
    host=report(A)
    public={'paintedPerSecond':round(rate,2),'delayAddedMs':round(lag*1000),
            'end':end,'host':host,'seconds':seconds}
    exchange = [x for x in times if x[0]>=at]
    public['packets'] = len(exchange)
    if len(exchange)>1:
        public['medianUpstreamMs'] = round(1000*statistics.median(y-x for x,y,_ in exchange))
        public['medianBetweenCallsMs'] = round(1000*statistics.median(x[0]-y[1]-lag for x,y in zip(exchange[1:], exchange)))
    for key in ['captureMs','encodeMs','rtt','requestedFps']:
        values = [r[key] for r in readings.values() if isinstance(r.get(key),(float,int))]
        if values: public['median_'+key] = statistics.median(values)
    print(label,json.dumps(public),flush=True)
    public['samples'] = list(readings.values())
    results[label]=public
    if required:
        assert end.get('page') and end.get('status')=='Online' and rate>0, label
        assert host.get('sameTab') and host.get('loads')==1 and host.get('displays')==1, label

def online():
    r=report(B)
    return r.get('status')=='Online' and r.get('page') and r.get('frames',0)>=2

def rate(value):
    send(B,'rate',value.encode())
    wait_for(value+' receiver selection',lambda:report(B).get('rate')==value,14)
    time.sleep(2)

def launch(serial):
    apk=Path('trial/Wut-Browser-0.3.9-test.5.apk')
    assert hashlib.sha256(apk.read_bytes()).hexdigest()=='bb7e651df2eb9b5874445b74ea15c848efed0873c50224b437b9f5b18a22aea4'
    adb(serial,'install',str(apk))
    component=TRIAL+'/'+PACKAGE+'.MainActivity'
    assert b'Status: ok' in adb(serial,'shell','am','start','-W','-n',component)
    time.sleep(4)
    assert adb(serial,'shell','pidof',TRIAL).strip()
    assert TRIAL.encode() in adb(serial,'shell','dumpsys','activity','activities')
    print(serial,'signed trial launched',flush=True)
    adb(serial,'shell','am','force-stop',TRIAL)
    for path in ('debug/app-debug.apk','androidTest/debug/app-debug-androidTest.apk'):
        adb(serial,'install','-t','app/build/outputs/apk/'+path)

for dev in [A,B]: launch(dev)
adb(A,'forward','tcp:49638','tcp:49637')
with socketserver.ThreadingTCPServer(('127.0.0.1',49637),Bridge) as bridge:
    bridge.daemon_threads=True
    threading.Thread(target=bridge.serve_forever,daemon=True).start()
    try:
        begin(A,'sender')
        def ready():
            try: return get(A,'ready').strip()==b'1'
            except RuntimeError: return False
        wait_for('new local invitation',ready)
        ticket=get(A,'invite')
        assert ticket.startswith(b'WUT2.') and len(ticket)<=1205
        send(B,'invite',ticket)
        del ticket
        begin(B,'receiver')
        wait_for('paired moving page',online,60)
        time.sleep(8)
        sample('local',10)
        rate('s5')
        sample('local-fixed-5',10)
        rate('auto')
        lag=.170
        time.sleep(3)
        sample('simulated-delay',10)
        rate('s5')
        sample('delay-fixed-5',10)
        rate('auto')
        lag=0
        outage=True
        wait_for('observed connection loss',lambda:report(B).get('status') in ('Recovering','Unreachable'),16)
        time.sleep(1)
        outage=False
        wait_for('reconnected original tab',online,25)
        sample('restored',5)
        adb(A,'shell','input','keyevent','KEYCODE_SLEEP')
        wait_for('non-interactive host',lambda:report(A).get('screenOn') is False,12)
        sample('host-display-off',9,False)
        rate('s5')
        sample('screen-off-fixed-5',9,False)
        rate('auto')
        adb(A,'shell','input','keyevent','KEYCODE_WAKEUP')
        adb(A,'shell','wm','dismiss-keyguard')
        wait_for('display on',lambda:report(A).get('screenOn') and online(),25)
        sample('host-awake',5)
        adb(A,'shell','dumpsys','battery','unplug')
        adb(A,'shell','cmd','power','set-mode','1')
        time.sleep(3)
        sample('power-save-requested',5,False)
        adb(A,'shell','cmd','power','set-mode','0')
        adb(A,'shell','dumpsys','battery','reset')
        wait_for('online after saver',online,25)
        send(A,'finish')
        done(A,20)
        del tests[A]
        assert get(A,'revoked').strip()==b'1'
        wait_for('revoked receiver',lambda: report(B).get('status') in ('Recovering','Unreachable'),20)
        send(B,'done')
        done(B,20)
        print('PASS. Separate Android emulators, private WUT2 grant, one document and tab, revoke closed the display.',flush=True)
    finally:
        bridge.shutdown()
        Path('paired-results.json').write_text(json.dumps(results,indent=2))
        for dev,proc in tests.items():
            if proc.poll() is None:
                try: print(dev,'last metrics',report(dev),flush=True)
                except Exception: pass
                proc.terminate()
