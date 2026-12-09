"""Independent readback of exact public R8 browser evidence; no new gameplay claims."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import zipfile

PINS = {
    "original": [
        (16306450783, "29fabddc20a54d31fd9123deaf6593f9b39fd66325ee4fadce4ac1f7a7cdfec6", "chromium", "/", "PASS", None),
        (16305396382, "ca731eb903943e3afb5b38bca5afcf761f4d790e104fe5a2127056379f6789d7", "chromium", "/oxce-mod-studio/preview/", "PASS", None),
        (16305488414, "cc096f91c64ee59cf7dab95e5403745d4dd68e401496c17c96e38257854b94a8", "firefox", "/oxce-mod-studio/preview/", "PASS", None),
        (16303519802, "399ff50aba2faca766e2906f26ee89429829d16a67a1c7d56c2ff4864d5775dc", "webkit", "/oxce-mod-studio/preview/", "FAIL", None),
    ],
    "followup": [
        (16306533454, "43ebd77576dfd2ae660a46bf1e391eb44e2619997ea5b18dce11f9487ac4317c", "webkit", "/oxce-mod-studio/preview/", "PASS", "same-document"),
        (16305279151, "f2425804330cca79c2d7c295ebfc519bbec29c1ac840db679619ecd5f5650f91", "webkit", "/oxce-mod-studio/preview/", "PASS", "fresh-document"),
    ],
}

def require(condition, message):
    if not condition:
        raise ValueError(message)

def unique_object(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate JSON key: " + key)
        result[key] = value
    return result

def verify(path, pin):
    artifact, digest, browser, prefix, result, lifecycle = pin
    with path.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == digest,
                "provider archive digest mismatch")
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        require(0 < len(entries) <= 512, "unexpected entry count")
        require(sum(x.file_size for x in entries) <= 128 * 1024**2, "unexpected expanded size")
        names = [x.filename for x in entries]
        require(len(names) == len(set(names)), "duplicate archive entry")
        require(archive.testzip() is None, "archive CRC mismatch")
        receipts = [x for x in names if PurePosixPath(x).name == "pwa-observations.json"]
        require(len(receipts) <= 1, "ambiguous observation receipt")
        row = dict(artifact=artifact, sha256=digest, entries=len(entries),
                   providerResult=result, receiptPresent=bool(receipts), browser=browser,
                   prefix=prefix, lifecycle=lifecycle, scope="RETAINED_BROWSER_EVIDENCE")
        if not receipts:
            require(result == "FAIL", "passing job missing observation receipt")
            row["finding"] = "PRIMARY_RECEIPT_MISSING_IN_FAILED_JOB"
            return row
        receipt = json.loads(archive.read(receipts[0]), object_pairs_hook=unique_object)
        require(receipt["result"] == result, "job/receipt result disagreement")
        row["receiptResult"] = receipt["result"]
        if result == "FAIL":
            row["finding"] = "ORIGINAL_FAILURE_RETAINED"
            row["error"] = receipt.get("error")
            return row
        require(receipt["engine"] == "ACTUAL_COMPILED_OXCE", "wrong engine scope")
        require(receipt["completeGame"] == "NOT_QUALIFIED" and receipt["sourceGate"] == "BLOCKED",
                "misstated gameplay qualification")
        require(receipt["browser"] == browser and receipt["publicationPath"] == prefix, "wrong browser or prefix")
        require(receipt["nativeCampaign"]["base"] == "Web Base", "missing native campaign witness")
        require(receipt["offlineCacheReady"] is True and receipt["offlineReload"]["actualGame"] is True
                and receipt["offlineReload"]["exactBasesAndFunds"] is True, "missing offline native witness")
        require(receipt["modlab"]["offlineValidation"] is True and receipt["modlab"]["sharedStockSaveLoaded"] is True
                and receipt["modlab"]["exactBasesAndFunds"] is True and receipt["modlab"]["normalExit"] == 0,
                "missing ModLab witness")
        require(receipt["stalePreflight"]["newRuntimeStarted"] is False
                and receipt["stalePreflight"]["saveUnchanged"] is True
                and receipt["stalePreflight"]["previousDiagnosticsUnchanged"] is True,
                "missing stale-build refusal witness")
        require(receipt["pageErrors"] == [] and receipt["outsideScopeRequests"] == [],
                "unexpected page error or path request")
        require(receipt["audio"]["recording"] == "NATIVE_ENGINE_OUTPUT" and receipt["audio"]["nonzero"],
                "missing nonzero engine audio witness")
        if lifecycle:
            require(receipt["debugDocumentLifecycle"] == lifecycle and receipt["debugDocument"]["originRefused"] is True,
                    "missing exact offline lifecycle witness")
            require(receipt["targetCrashes"] == [] and not receipt.get("firstFailure"),
                    "unexpected crash/failure")
            require(receipt["screenshotAttempts"] and all(x["state"] == "PASS" for x in receipt["screenshotAttempts"]),
                    "screenshot attempts missing or failed")
        row.update(browserVersion=receipt["browserVersion"], base=receipt["nativeCampaign"]["base"],
                   validationTrace=receipt["modlab"]["actualTraceEvents"],
                   debugTrace=receipt["modlab"]["debugTraceEvents"],
                   campaignScope=receipt["completeGame"], sourceGate=receipt["sourceGate"])
        return row

def main():
    group, directory = sys.argv[1:]
    out = Path(directory)
    out.mkdir(parents=True, exist_ok=False)
    rows = []
    for pin in PINS[group]:
        artifact = pin[0]
        path = out / (str(artifact) + ".zip")
        with path.open("wb") as stream:
            subprocess.run(["gh", "api", f"repos/SemperSupra/oxce-mod-studio/actions/artifacts/{artifact}/zip"],
                           stdout=stream, check=True, timeout=120)
        rows.append(verify(path, pin))
        path.unlink()
        (out / "receipt.json").write_text(json.dumps({"group": group, "rows": rows,
             "release": "NOT_QUALIFIED", "deployment": "NOT_DEPLOYED"}, indent=2) + "\n")
        print(json.dumps(rows[-1], sort_keys=True))
    require(len(rows) == len(PINS[group]), "incomplete readback")

if __name__ == "__main__":
    main()
