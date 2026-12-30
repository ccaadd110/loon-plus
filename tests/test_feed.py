"""离线验证广告、视频、搜索词及 URL 范围，全部使用模拟数据。"""
import base64
import json
import re
import subprocess
import sys
from pathlib import Path

src=(Path(__file__).resolve().parents[1]/'Plugins/Bilibili-Plus.lpx').read_text('utf8')
rules=[s for s in src.splitlines() if s.startswith(('request if','response if'))]
switches=re.findall(r'^(\w+) = switch,true,type=boolean,',src,re.M)
assert len(set(switches))==19
for name in switches:
    assert any(('$'+'{'+name+'}') in s for s in rules),name
jq=sys.argv[1]
count=0
def apply(name,raw):
    global count
    r=next(s for s in rules if name+'}' in s and '.json.jq(' in s)
    expr=json.loads(r.split('response.json.jq(')[1][:-1])
    count+=1
    out=subprocess.check_output([jq,'-c',expr],input=json.dumps(raw).encode())
    return json.loads(out)
def check(name,raw,want):
    assert want==apply(name,raw),name
keep=[{'card_type':'video','title':'广告教程','ad_info':{}},{'id':1234567890123456789},{'goto':'live'},None]
ads=[{'is_ad':1},{'card_type':'ad_av'},{'card_goto':'vertical_ad_av'},{'goto':'ad'},{'ad_info':{'creative_id':'9'}}]
for key in ['storyFeed','homeFeed','relatedFeed']:
    for k in ['items','list']:
        check(key,{'data':{k:ads+keep,'more':1}},{'data':{k:keep,'more':1}})
    check(key,{'data':ads+keep},{'data':keep})
ordinary={'type':'video','title':'广告行业观察'}
promo={'type':'ad_inline'}
mixed={'banner_item':[promo,ordinary,{'type':'ad'}]}
landing={'data':{'items':[mixed,{'banner_item':[promo]}]+keep+ads}}
clean={'data':{'items':[{'banner_item':[ordinary]}]+keep+ads}}
check('banner',landing,clean)
check('homeFeed',landing,{'data':{'items':[mixed,{'banner_item':[promo]}]+keep}})
check('homeFeed',clean,{'data':{'items':[{'banner_item':[ordinary]}]+keep}})
check('splash',{'data':{'list':ads,'keep_ids':[8],'preload':[7],'config':{'mode':1}}},
      {'data':{'list':[],'keep_ids':[],'preload':[],'config':{'mode':1}}})
check('defaultWords',{'data':{'show':'推广','word':'活动','words':[1],'history':[1]}},
      {'data':{'show':'','word':'','words':[],'history':[1]}})
for key in ['homeFeed','banner','splash','defaultWords','relatedFeed','storyFeed']:
    for raw in [None,{'code':-401,'data':ads},{'data':{'other':ads}}]:
        check(key,raw,raw)
def matched(url):
    return [s for s in rules if re.search(s.split(" ~= /")[1].split('/ then ')[0],url)]
for host in ['app.bilibili.com','grpc.biliapi.net','app.biliapi.com','app.biliapi.net']:
    base='https://'+host+'/'
    for path in ['bilibili.app.viewunite.v1.View/PlayPause','bilibili.app.viewunite.v1.View/ViewEndPage',
                 'bilibili.app.interface.v1.Search/DefaultWords']:
        pair=matched(base+path+'?v=1')
        assert len(pair)==1 and 'grpc-status' in pair[0]
        assert base64.b64decode(pair[0].split('mock("plain", "')[1].split('"')[0])==bytes(5)
    for path in ['x/v2/dm/view','x/v2/dm/seg.so','x/v2/search/suggest','x/v2/search/history','x/v2/reply/add',
                 'bilibili.app.playerunite.v1.Player/PlayViewUnite','bilibili.community.service.dm.v1.DM/DmSegMobile',
                 'bilibili.community.service.dm.v1.DM/DmView','bilibili.community.service.dm.v1.DM/DmSegOtt']:
        assert not matched(base+path)
    assert len(matched(base+'x/v2/feed/index?test'))==2
assert not matched('https://app.bilibili.com.fake/x/v2/feed/index')
print('PASS',count,'JSON cases, 19 switches and 4-host exclusion checks')
