"""离线验收 GBF Plus。只使用回环请求、自制测试图和虚构 JSON，不需要账号。"""
import json
import os
import re
import runpy
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PLUGIN = ROOT.parents[1] / "Plugins" / "GBF-SkyLeap-ZH.lpx"
PNG = runpy.run_path(str(ROOT / "test-cache.py"))["png"]()
DONE = threading.Event()
CACHE_HOST = "https://prd-game-a-granbluefantasy.akamaized.net"
REQUESTS = []
FIXTURES = {
    "/resultmulti/content/index/11111111111": {
        "option": {"result_data": {"quest_name": "测试副本", "quest_id": "21",
                   "rewards": {"reward_list": {"1": [{"item_kind": 10, "id": "20004", "count": 2}],
                                               "3": [{"item_kind": 10, "id": "215"}]}}}},
        "profile": {"nickname": "PRIVATE_TEST"}},
    "/arcarum3/dungeon/content/index/0": {"option": {"dungeon": {
        "map_id": 2, "current_node_id": 1, "node_list": [
            dict(node_id=i, position_x=x, position_y=y, adjacent_node_ids=links, node_type=k)
            for i, x, y, links, k in [(1, 110, 22, [2, 3], 0), (2, 20, 100, [4], 2),
                                       (3, 200, 100, [], 6), (4, 80, 190, [], 1)]]}}},
    "/rest/arcarum3/dungeon/move_node": {"map_id": 2, "current_node_id": 2, "total_turn": 2},
    "/rest/arcarum3/dungeon/retire_dungeon": {"success": True},
}


def baseline():
    js = """import {officialPlugin} from './trial-build.mjs'
    import {execFileSync} from 'node:child_process'
    const base=execFileSync(process.execPath,['build-cache.mjs','--release','--test-base'],{encoding:'utf8'})
    process.stdout.write(officialPlugin(base).replace('1.2.0 正式','1.2.1-beta.7 测试')
      .replace('#!version = 1.2.0','#!version = 1.2.1-beta.7'))"""
    return subprocess.check_output(["node", "--input-type=module", "-e", js], cwd=ROOT, encoding="utf8")


def previous():
    js = """import {buildPlus} from './plus-build.mjs'
    import {execFileSync} from 'node:child_process'
    const opts={encoding:'utf8'}
    const base=execFileSync(process.execPath,['build-cache.mjs','--release','--test-base'],opts)
    process.stdout.write(buildPlus(base,8))"""
    return subprocess.check_output(["node", "--input-type=module", "-e", js], cwd=ROOT, encoding="utf8")


def load_rule(html, rule, allow):
    if not rule.startswith("response if ") or "response.body.replace" not in rule:
        return html
    guards = re.findall(r"\$\{(\w+)\} == true", rule.split(" then ")[0])
    if any(key not in allow for key in guards):
        return html
    if not re.match(re.search(r"~= /(.+?)/ then", rule)[1], "https://game.granbluefantasy.jp/"):
        return html
    pattern = re.search(r"body.replace\(/(.+?)/i?, ", rule)[1]
    text = rule.split(chr(96))[1]
    if '<link rel="preload"' in text:
        return html
    if 'id="gbf-zh-295"' in text:
        text = '<meta id="gbf-zh-295"></head>'
    if "gbf-images-beta-v2" in text:
        text = text.replace(CACHE_HOST, SERVER)
    return re.sub(pattern, lambda _: text, html, count=1)


def html_for(mode):
    plugin = OLD if mode in ("before", "rollback") else PLUGIN.read_text("utf8")
    if mode == "planBack":
        plugin = PREVIOUS
    allow = {"enableZH", "showPanel", "assetsPlus"}
    if mode in ("record", "warm", "clear", "archive", "limited"):
        allow.update(("trackRuns", "mapGuide"))
    if mode.startswith("plan") and mode not in ("planOff", "planLocal", "planSeed"):
        allow.add("wifiPrefetch")
    if mode in ("sceneSeed", "sceneOff", "adaptSeed", "adaptOff", "planSeed"):
        allow.remove("assetsPlus")
    if mode in ("entry", "hop", "quick"):
        allow.add("localReport")
    if mode == "sceneHidden":
        allow.remove("showPanel")
    if mode == "off":
        allow.clear()
    link = '<link rel="stylesheet" href="' + SERVER + '/assets/123/css/common/index.css">'
    html = "<!doctype html><html><head>" + (link if mode == "late" else "") + "</head>"
    for line in plugin.splitlines():
        html = load_rule(html, line, allow)
    setup = (ROOT / "test-plus-setup.js").read_text("utf8")
    checks = (ROOT / "test-plus-dock.js").read_text("utf8") + "\n" + (ROOT / "test-plus-client.js").read_text("utf8")
    if mode in ("entry", "hop", "quick"):
        checks = (ROOT / "test-plus-entry.js").read_text("utf8")
    if mode == "hop":
        setup += ";sessionStorage.setItem('gbf-plus-hop-v1',JSON.stringify([Date.now()+15000,51,45,2,2]))"
    if mode.startswith("scene"):
        checks = (ROOT / "test-plus-scene.js").read_text("utf8")
    if mode.startswith("plan"):
        checks = (ROOT / "test-plus-advance.js").read_text("utf8")
    if mode.startswith("adapt"):
        checks = (ROOT / "test-plus-adaptive.js").read_text("utf8")
    body = '<body><p id="result">START</p><img src="/hold"><script>'
    return (html.replace("<script>", "<script>" + setup +
            "</script><script>", 1) + body + checks + "</script></body></html>").encode()


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, kind, data):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Security-Policy", "default-src 'self'; connect-src 'self' blob:; "
                         "img-src 'self' blob:; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'")
        self.send_header("Cache-Control", "public,max-age=400" if kind == "image/png" else "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/":
            return self.reply("text/html; charset=utf-8", html_for(self.path[2:]))
        if path in FIXTURES:
            REQUESTS.append(path)
            return self.reply("application/json", json.dumps(FIXTURES[path]).encode())
        if path.endswith("/index.css"):
            css = '.unused{background-image:url("' + SERVER + '/assets/img/sp/old.png")}'
            return self.reply("text/css", css.encode())
        if path.startswith("/assets/img/"):
            REQUESTS.append(path)
            return self.reply("image/png", PNG)
        if path == "/probe/slow":
            time.sleep(1.55)
        if path == "/hold":
            DONE.wait(28)
        if path == "/done":
            DONE.set()
        return self.reply("text/plain", b"ok")


def check(mode, folder):
    DONE.clear()
    chrome = os.environ.get("PLUS_BROWSER", os.path.join(os.environ.get("ProgramFiles", ""),
                            r"Google\Chrome\Application\chrome.exe"))
    route = "#quest/assist" if mode.startswith("plan") else "#raid_multi/11111111111"
    if mode in ("hop", "quick"):
        route = "#result_multi/11"
    url = SERVER + "/?" + mode + route
    args = [chrome, "--headless", "--no-first-run", "--disable-background-networking", "--disable-gpu",
            "--disable-extensions", "--window-size=390,820", "--user-data-dir=" + folder, "--dump-dom", url]
    proc = subprocess.run(args, capture_output=True, timeout=38, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    marker = re.search(r'<p id="result">([^<]*)</p>', proc.stdout.decode("utf8", "replace"))
    status = marker[1] if marker else "浏览器没有返回结果"
    print(mode, status[:400], flush=True)
    if not marker:
        print(proc.stderr.decode("utf8", "replace")[-500:])
    assert status == "PASS", mode


def suite(phases):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        for phase in phases:
            check(phase, folder)


if __name__ == "__main__":
    OLD = baseline()
    PREVIOUS = previous()
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as site:
        SERVER = "http://127.0.0.1:" + str(site.server_port)
        threading.Thread(target=site.serve_forever, daemon=True).start()
        try:
            suite(("before", "default", "late", "record", "warm", "off", "rollback", "clear", "archive", "limited"))
            suite(("entry", "hop", "quick"))
            suite(("metrics",))
            suite(("sceneSeed", "sceneLearn", "sceneOff", "sceneHidden", "sceneSleep", "sceneRepeat", "sceneEmpty"))
            suite(("adaptSeed", "adapt1", "adapt2", "adapt3", "adaptOff", "adaptCheck"))
            suite(("planSeed", "planLocal", "planOff", "planNoWifi", "planCancel", "planSleep",
                   "planWifi", "planLate", "planBack", "planReuse", "planBudget"))
        finally:
            site.shutdown()
    assert REQUESTS.count("/assets/img/sp/old.png") == 1, REQUESTS
    assert REQUESTS.count("/resultmulti/content/index/11111111111") == 5, REQUESTS
    assert len([p for p in REQUESTS if p.endswith("/scene.png")]) == 5, REQUESTS
    assert not any("/smart-fixture/" in p for p in REQUESTS), "预热误发网络请求"
    assert sum("pre-cap" in p for p in REQUESTS) == 4, REQUESTS
    assert REQUESTS.count("/assets/img/sp/cjs/pre-new.png") == 1, REQUESTS
    assert REQUESTS.count("/assets/img/sp/cjs/pre-late.png") == 1, REQUESTS
    assert not any("/pre-local" in p or "/pre-blocked" in p for p in REQUESTS), "误发请求"
    print("PASS 预测、独立大图、网络限制、取消、合并与跨页复用")
    print("PASS 自适应预热、四场景三轮调整与持久化")
    print("PASS 场景学习、重开、前台命中、快速切换、关闭与清空")
    print("PASS 浮窗拖动与记忆、升级、重开、去重、关闭、回退、分库清理、历史上限和存储不可用")
