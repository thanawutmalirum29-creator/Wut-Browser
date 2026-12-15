from pathlib import Path
import datetime, hashlib, json, subprocess, sys, tempfile
root = Path(sys.argv[1])
commit = sys.argv[3] if len(sys.argv) > 3 else "HEAD"
script = subprocess.check_output(["git", "show", commit + ":scripts/diagnose-api35-profile-panel.sh"], cwd=root, text=True)
chunks = script.split("python3 - <<'PY'\n")[1:]
order_code = next(c.split("\nPY", 1)[0] for c in chunks if "actual-order.json" in c)
selection = [
 "dev.wut.browser.BrowserDeviceTest#sameProfileSharesStorageAndDifferentProfilesIsolateStorage",
 "dev.wut.browser.NetworkDeviceTest#isolatedProfileStoresAndWebViewsSurviveBothRouteChanges",
 "dev.wut.browser.LocalizationDeviceTest#persistedEnglishAndThaiRenderTheMenuAndNetworkExplanations",
 "dev.wut.browser.ProfileLocalizationDeviceTest#englishAndThaiExplainProfilesAndCancelDestructiveActions",
]
cases = [
 ("all_pass", [0,0,0,0], False, 0, 0),
 ("prelude_skipped", [-3,0,0,0], False, 0, 1),
 ("prelude_failed", [-2,0,0,0], False, 1, 1),
 ("target_skipped", [0,0,0,-3], False, 0, 1),
 ("target_failed_original_preserved", [0,0,0,-2], False, 1, 0),
 ("wrong_order", [0,0,0,0], True, 0, 1),
]
results=[]
for name,codes,reverse,parser_expected,order_expected in cases:
 with tempfile.TemporaryDirectory(prefix="wut-prelude-order-") as tmp:
  temp=Path(tmp);out=temp/"diagnostic-profile-panel";out.mkdir()
  (out/"source.json").write_text(json.dumps({"selection":selection}))
  pairs=list(zip(selection,codes))
  if reverse:pairs[0],pairs[1]=pairs[1],pairs[0]
  raw=[]
  for identity,code in pairs:
   cls,method=identity.split("#")
   for status in [1,code]:
    raw += [f"INSTRUMENTATION_STATUS: class={cls}",f"INSTRUMENTATION_STATUS: test={method}",f"INSTRUMENTATION_STATUS_CODE: {status}"]
  raw.append("INSTRUMENTATION_CODE: -1")
  (out/"instrumentation-raw.txt").write_text("\n".join(raw)+"\n")
  parser=subprocess.run([sys.executable,str(root/"scripts/parse-instrumentation.py"),str(out/"instrumentation-raw.txt"),str(out/"android-tests.xml")],capture_output=True,text=True)
  order=subprocess.run([sys.executable,"-c",order_code],cwd=temp,capture_output=True,text=True)
  row={"case":name,"parserExit":parser.returncode,"orderExit":order.returncode,"expectedParserExit":parser_expected,"expectedOrderExit":order_expected,"matches":parser.returncode==parser_expected and order.returncode==order_expected}
  receipt=out/"actual-order.json"
  if receipt.exists():row["actualOrder"]=json.loads(receipt.read_text())
  results.append(row)
receipt={"scope":"Owned minimal raw instrumentation fixtures exercise only the exact diagnostic order/outcome checker and unchanged parser; no product, emulator or native test is executed.","reviewedAtUTC":datetime.datetime.now(datetime.timezone.utc).isoformat(),"source":subprocess.check_output(["git","rev-parse",commit],cwd=root,text=True).strip(),"scriptSHA256":hashlib.sha256(script.encode()).hexdigest(),"orderCodeSHA256":hashlib.sha256(order_code.encode()).hexdigest(),"cases":results,"passed":sum(x["matches"] for x in results),"total":len(results)}
Path(sys.argv[2]).write_text(json.dumps(receipt,indent=2)+"\n")
print(json.dumps({"source":receipt["source"],"passed":receipt["passed"],"total":receipt["total"],"cases":[{"name":x["case"],"parser":x["parserExit"],"order":x["orderExit"],"expectedOrder":x["expectedOrderExit"]} for x in results]}))
sys.exit(0 if receipt["passed"]==receipt["total"] else 1)
