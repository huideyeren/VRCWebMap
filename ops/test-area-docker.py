"""Run a disposable PostgreSQL + API smoke test from the project directory."""
import base64
import http.cookiejar
import json
import secrets
import subprocess
import time
import urllib.request
from pathlib import Path
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

root = Path(__file__).resolve().parents[1]
project = "area-test-" + secrets.token_hex(6)
config = json.loads(subprocess.check_output(
    ["docker", "compose", "-f", "docker-compose.yml", "config", "--format", "json"], cwd=root))
services = {name: config["services"][name] for name in ("backend", "postgres")}
for service in services.values():
    service.pop("networks", None)
    service.pop("ports", None)
services["postgres"]["volumes"] = []
services["backend"]["ports"] = ["127.0.0.1::8080"]
manifest = json.dumps({"services": services})


def compose(*args, capture=False):
    return subprocess.run(["docker", "compose", "-p", project, "-f", "-", *args],
                          input=manifest, text=True, cwd=root, check=True,
                          stdout=subprocess.PIPE if capture else None).stdout


def post(path, **fields):
    request = urllib.request.Request(url + path, data=json.dumps(fields).encode(),
                                     headers={"Content-Type": "application/json"})
    with client.open(request, timeout=20) as response:
        body = json.load(response)
        return body.get("value", body)


def check():
    for attempt in range(60):
        try:
            client.open(url + "/auth/dev/login/admin", timeout=5).close()
            break
        except OSError:
            if attempt == 59:
                raise
            time.sleep(1)
    assert b"/assets/kml-export.js" in client.open(url + "/kml-export.html", timeout=10).read()
    post("/users/profile", vrChatDisplayName="AreaTester")
    points = [("Tokyo", 139.7671, 35.6812, 13), ("Osaka", 135.498, 34.702, 27),
              ("Paris", 2.3522, 48.8566, 102), ("Ocean", -145, 0, 13)]
    items = "".join(f"<Placemark><name>{name}</name><Point><coordinates>{x},{y}</coordinates>"
                    "</Point></Placemark>" for name, x, y, code in points)
    kml = f'<kml xmlns="http://www.opengis.net/kml/2.2"><Document>{items}</Document></kml>'
    payload = dict(fileName="area.kml", contentBase64=base64.b64encode(kml.encode()).decode(),
                   defaultAreaCode=13)
    preview = post("/spots/import/kml/preview", **payload)["items"]
    assert [p["areaCode"] for p in preview] == [p[3] for p in points], preview
    assert [p["isSelectedByDefault"] for p in preview] == [True, True, True, False], preview
    saved = post("/spots/import/kml", **payload, selectedSourceIndexes=[0, 1, 2], confirmations=[])
    assert [p["areaCode"] for p in saved["spots"]] == [13, 27, 102], saved
    assert all(s.get("registeredAt") for s in saved["spots"])
    print("KML preview, fallback and import OK")
    old = post("/spots/create", name="Kyoto", latitude=35.0116, longitude=135.7681,
               areaCode=13, description="出典KML: old")["spot"]
    path = "/spots/reassign-areas"
    changes = post(path, selected=[])["candidates"]
    assert len(changes) == 1 and changes[0]["id"] == old["id"], changes
    assert changes[0]["newAreaCode"] == 26 and changes[0]["hasKmlSource"], changes
    assert post(path, selected=changes)["updated"] == 1
    assert post(path, selected=changes)["skipped"] == 1
    spots = post("/spots/list")["spots"]
    assert next(s for s in spots if s["id"] == old["id"])["areaCode"] == 26
    def instant(value):
        return datetime.fromisoformat(value.replace("Z", "+00:00"))

    created = instant(old["registeredAt"])
    repaired = next(s for s in spots if s["id"] == old["id"])
    assert instant(repaired["registeredAt"]) == created
    print("PostgreSQL area repair and stale selection OK")
    edited = post("/spots/update", id=old["id"], name="Kyoto edited", latitude=35.0116,
                  longitude=135.7681, areaCode=26, description="edited")["spot"]
    assert instant(edited["registeredAt"]) == created
    exported = post("/spots/export/kml", spotIds=[old["id"], saved["spots"][0]["id"]], publicBaseUrl=url)
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    placemarks = ET.fromstring(exported["content"]).findall(".//k:Placemark", ns)
    assert len(placemarks) == 2
    for point, expected in zip(placemarks, [created, instant(saved["spots"][0]["registeredAt"])]):
        value = point.findtext("k:ExtendedData/k:Data[@name='vrcwebmap:registeredAt']/k:value", namespaces=ns)
        assert value and value.endswith("Z") and instant(value) == expected, value
        jst = expected.astimezone(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M:%S JST")
        assert "登録日時: " + jst in point.findtext("k:description", namespaces=ns)
    print("Registration time, edit, KML JST and UTC OK")
    rounded = post("/spots/create", name="Rounding", latitude=35.6812355, longitude=-139.7671255,
                   areaCode=108, description="test")["spot"]
    assert (rounded["latitude"], rounded["longitude"]) == (35.681236, -139.767126), rounded
    print("Coordinate rounding OK")


if not __debug__:
    raise RuntimeError("Run without Python optimization")
compose("config", "--quiet")
compose("build", "backend")
try:
    compose("up", "-d", "--no-build")
    url = "http://" + compose("port", "backend", "8080", capture=True).strip()
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    check()
finally:
    compose("down", "--volumes")
