"""用 python test_reader.py [jq 可执行文件路径] 离线检查规则和模拟数据。"""
import json
import re
import subprocess
import sys
from pathlib import Path

plugin = (Path(__file__).parents[1] / "Plugins" / "Zhihu-Reader-Plus.lpx").read_text("utf8")
rules = [s for s in plugin.splitlines() if s.startswith(("request if ", "response if "))]
patterns = [re.compile(s.split(" ~= /")[1].split("/ then ")[0]) for s in rules]
base = "https://api.zhihu.com/"


def matches(url):
    return [i for i, pattern in enumerate(patterns) if pattern.search(url)]


def filter_feed(value, index=1):
    expression = json.loads(rules[index].split("response.json.jq(")[1][:-1])
    jq = sys.argv[1] if len(sys.argv) > 1 else "jq"
    raw = subprocess.check_output([jq, "-c", expression], input=json.dumps(value).encode())
    return json.loads(raw)


def test_scope():
    assert plugin.splitlines()[0] == "#!name = 知乎去广告 Plus"
    lines = plugin.splitlines()
    assert lines[1].startswith("#!icon = https://is1-ssl.mzstatic.com/image/thumb/")
    assert lines[1].endswith("/512x512bb.jpg")
    assert lines[2].startswith("#!desc = ")
    assert lines[3] == "#!version = 0.6.0"
    assert re.findall(r"^(\w+) = switch,true,type=boolean,", plugin, re.M) == [
        "skipLaunch", "skipFeed", "skipNextAds", "skipBottom"
    ]
    assert len(rules) == 23
    assert plugin.split("[MITM]")[1].strip() == "hostname = api.zhihu.com"
    for endpoint in ("launch_v2", "real_time_launch_v2", "banners_v3/app_topstory_banner"):
        assert matches(base + "commercial_api/" + endpoint + "?v=1") == [0]
    for path in ("topstory/recommend", "topstory/recommend_v2"):
        assert matches(base + path + "/") == [1, 5, 20]
        assert matches(base + path + "?cursor=abc") == [1, 5, 20]
    for path in ("next-bff", "next-data", "next-render"):
        assert matches(base + path + "?cursor=abc") == [2]
    for path in ("questions/42/feeds", "questions/42/answers", "v4/questions/42/answers"):
        assert matches(base + path + "?cursor=abc") == [3]
    for path in (
        "next-bff/other", "next-data-v2", "questions/x/feeds", "questions/42/answers/7",
        "v4/questions/42", "answers/42", "answers/42/recommendations",
        "v5.1/topics/answer/42/relation", "topstory/recommend/next",
        "commercial_api/launch_v2_more", "account/login", "comment_v5/answers/42/root_comment",
    ):
        assert not matches(base + path + "?cursor=abc")
    assert not matches("https://www.zhihu.com/appview/v2/answer/42")
    assert not matches("https://api.zhihu.com.invalid/topstory/recommend")


def test_cards():
    keep = [
        {"type": "feed", "id": 9876543210123456789}, {"type": "common_card"},
        {"type": "answer"}, {"type": "read"}, "other", None, 123, {},
    ]
    ads = [{"type": k} for k in ("feed_advert", "ad", "advertisement", "feed_ad")]
    page = {"data": ads[:1] + keep + ads[1:], "paging": {"next": "test", "is_end": False}}
    assert filter_feed(page) == dict(page, data=keep)
    for value in (None, False, {}, [], 13, {"data": {}}, {"data": None}, {"data": []}, {"error": 403}):
        assert filter_feed(value) == value


def test_next():
    keep = [
        {"type": "answer", "id": 9876543210123456789},
        {"type": "read"}, {"type": "paid"}, {"type": "ad", "next_guide": {"title": "推荐"}},
        {"type": "article"}, {"origin_data": {"type": "answer", "resource_type": "ad"}},
        {"type": "ad", "data": {"answer_type": "PAID"}}, None, 9, "article", {},
        {"data": "x"}, {"target": [1]}, {"type": "unknown", "adjson": "abc"},
    ]
    ads = [
        {"type": "ad"}, {"type": "feed_advert"}, {"origin_data": {"resource_type": "AD_CARD"}},
        {"adjson": '{"ad":1}'}, {"origin_data": {"type": "next_ad"}},
        {"type": "feed_advert", "content": "模拟广告文案"},
    ]
    for cards, expected in [(keep, keep), (ads, ads), (ads[:2] + keep + ads[2:], keep), ([], [])]:
        page = {"paging": {"next": "xx", "is_end": False}, "data": cards}
        cleaned = dict(page, data=expected)
        assert filter_feed(page, 2) == cleaned
        assert filter_feed({"data": page}, 2) == {"data": cleaned}
    for value in [None, {}, False, 12, "bad", {"data": None}, {"data": {"data": {}}}, {"error": 400}]:
        assert filter_feed(value, 2) == value


def test_footer():
    body = {"type": "answer", "id": 9876543210123456789, "content": "正文里提到广告",
            "next_guide": {"title": "下一条"}, "comment_count": 42}
    wrapped = {"origin_data": body, "target": body, "data": body}
    page = {"paging": {"next": "next", "is_end": False}, "query_info": {"a": 1}}
    for index in (2, 3):
        for key in ("ad_info", "adjson", "ad_json", "ad_card"):
            marked = dict(body, **{key: {"title": "模拟广告"}})
            payload = [marked, dict.fromkeys(wrapped, marked)]
            for source, expected in [(payload, [body, wrapped]),
                                     ({"data": payload, key: {}}, {"data": [body, wrapped]})]:
                assert filter_feed({**page, key: {}, "data": source}, index) == dict(page, data=expected)
        for value in ({"error": 403, "ad_info": {}}, {"data": [None, "文本", {"type": "article"}]}):
            assert filter_feed(value, index) == value


def test_bottom():
    root = base + "commercial_api/"
    assert 'skipBottom} == true' in rules[4] and 'response.status} == 200' in rules[4]
    for suffix in ("", "/", "?x=1"):
        assert matches(root + "answer/42/bottom-v2" + suffix) == [4, 6]
    for path in ("article/42/bottom-v2/extra", "answer/x/bottom-v2", "answer/42/bottom-v2/other",
                 "answer/42/bottom-v21", "answer/42/comments"):
        assert not matches(root + path)
    assert not matches("https://www.zhihu.com/api/v4/answers/1/recommendations")
    assert filter_feed({"adjson": "mock advertisement"}, 4) == {}
    for value in (None, False, {}, {"error": True, "adjson": "ad"}, {"adjson": [1]},
                  {"data": [{"type": "answer"}], "adjson": "ad"}, 123, []):
        assert filter_feed(value, 4) == value


if __name__ == "__main__":
    test_scope()
    test_cards()
    test_next()
    test_footer()
    test_bottom()
    print("PASS")
