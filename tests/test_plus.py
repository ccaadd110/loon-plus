"""离线检查插件规则、广告卡片及普通弹幕相关接口。"""
import json
from pathlib import Path
import re
import subprocess
import sys

base = Path(__file__).parent
source = (base.parent / 'Plugins' / 'Bilibili-Plus.lpx').read_text('utf8')
rules = [s for s in source.splitlines() if s.startswith(("request if ", "response if "))]
patterns = [re.compile(s.split(" ~= /")[1].split("/ then ")[0]) for s in rules]
root = "https://app.bilibili.com/x/v2/"


def matched(url):
    return [i for i, p in enumerate(patterns) if p.search(url)]


def test_scope():
    assert len(rules) == 5
    assert source.count(" = switch,true,") == 4
    hosts = "app.bilibili.com, grpc.biliapi.net"
    assert source.split("[MITM]")[1].strip() == "hostname = " + hosts
    assert source.startswith("#!name = Bilibili 去广告 Plus\n#!icon = https://is1-ssl.mzstatic.com/")
    assert source.count("[Script]") == 1 and "[Rule]" not in source
    for path in ["brand/list", "event/list2", "list", "show"]:
        assert matched(root + "splash/" + path + "?v=1") == [0]
    for i, suffix in enumerate(["/story/cart", "", "/story", "/relate/story"], 1):
        for tail in ["", "/", "?cursor=mock"]:
            assert matched(root + "feed/index" + suffix + tail) == [i]
    for path in ["feed/index2", "feed/index/story/next", "splash/list/banner", "dm/view", "dm/seg.so"]:
        assert not matched(root + path)
    for host in ("app.bilibili.com", "grpc.biliapi.net", "api.bilibili.com"):
        for path in ("bilibili.community.service.dm.v1.DM/DmView",
                     "bilibili.community.service.dm.v1.DM/DmSegMobile",
                     "bilibili.app.viewunite.v1.View/ViewProgress",
                     "bilibili.app.viewunite.v1.View/View",
                     "bilibili.app.playerunite.v1.Player/PlayViewUnite",
                     "x/v2/dm/web/view", "x/v2/dm/list.so"):
            assert not matched("https://" + host + "/" + path)
    assert not matched("https://app.bilibili.com.invalid/x/v2/feed/index")


def test_filters():
    expressions = {json.loads(s.split("response.json.jq(")[1][:-1]) for s in rules[2:]}
    assert len(expressions) == 1
    cmd = [sys.argv[1] if len(sys.argv) > 1 else "jq", "-c", expressions.pop()]
    keep = [{"card_goto": "av", "id": 9876543210123456789},
            {"card_goto": "live", "ad_info": {"creative_id": 0, "is_ad": False}},
            {"card_goto": "vertical_av"}, {"card_type": "address"}, {"ad_info": {}},
            {"card_type": "video", "title": "广告设计教程"}, {}, None, "other"]
    ads = [{"card_goto": "ad_av"}, {"card_type": "vertical_ad_av"}, {"is_ad": True},
           {"ad_info": {"creative_id": "456"}}, {"ad_info": {"is_ad": 1}}]
    cards = ads[:2] + keep + ads[2:]
    fixtures = [({"data": cards}, {"data": keep})]
    for field in ("items", "list"):
        page = {"code": 0, "data": {field: cards, "cursor": "next", "has_more": True}}
        fixtures.append((page, {"code": 0, "data": {field: keep, "cursor": "next", "has_more": True}}))
    for obj in [None, [], False, 1, "bad", {"code": -1, "data": cards}, {"data": {"other": ads}}]:
        fixtures.append((obj, obj))
    raw = "\n".join(json.dumps(obj) for obj, _ in fixtures).encode()
    out = subprocess.check_output(cmd, input=raw).splitlines()
    assert [json.loads(line) for line in out] == [expected for _, expected in fixtures]


if __name__ == "__main__":
    test_scope()
    test_filters()
    print("PASS: endpoint isolation and 10 response fixtures")
