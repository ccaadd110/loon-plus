"""检查 0.6.0 新增场景、分组开关与数据保护。仅用合成数据。"""
import json
import re
import subprocess
import sys
from pathlib import Path

full = (Path(__file__).parents[1]/'Plugins/Zhihu-Reader-Plus.lpx').read_text('utf8')
args = dict(re.findall(r'^(\w+) = switch,(true|false),type=boolean,',full,re.M))
assert args == dict(skipLaunch='true',skipFeed='true',skipNextAds='true',skipBottom='true',
                    trimMember='false',trimSuggest='false')
assert full.count(' = switch,') == len(args)
assert not any(x in full for x in ['[Script]', '[Rule]', '[Host]'])
lines = full.split('[Rewrite]\n')[1].split('\n[MITM]')[0].strip().splitlines()
assert len(lines)==23

def group(line):
    return re.match(r'^(?:request|response) if \$\{(\w+)\} == true && ',line)[1]

assert [group(s) for s in lines[:5]]==['skipLaunch','skipFeed','skipNextAds','skipNextAds','skipBottom']
assert {group(s) for s in lines}==set(args)
# 前五条沿用 0.5.0，其场景覆盖见 test_reader.py。
rules=[]
for line in lines[5:]:
    assert 'request.method} == "GET"' in line and 'response.status} == 200' in line
    key=group(line)
    pattern=re.compile(line.split(' ~= /')[1].split('/ then ')[0])
    expr=json.loads(line.split("response.json.jq(")[1][:-1])
    rules.append((key,pattern,expr))
base="https://api.zhihu.com/"
def match(path):
    return [k for k,p,e in rules if p.search(base+path)]
for path in ['next-bff','next-data','next-render','questions/11/answers','questions/12/feeds',
             'comment_v5/answers/123/root_comment','comments/23/child_comments','account/login',
             'member/orders','cashier/pay','me','unlimited/go/my_card/detail','articles/23',
             'search/suggest','search/history','moments/people','topstory/recommend/next','vip/renew']:
    assert not match(path+'?q=a'),path
for key,p,e in rules:
    for path in ['https://api.zhihu.com.evil.test/','http://api.zhihu.com/','https://www.zhihu.com/']:
        assert not p.search(path+'topstory/recommend')
checked=set()
count=0
def check(path,key,pairs):
    global count
    exprs=[e for k,p,e in rules if k==key and p.search(base+path+'?cursor=1')]
    assert len(exprs)==1,(path,key)
    assert key in match(path+'/') and key not in match(path+'/invalid')
    unchanged=[False,None,1,[],"bad",{},{"error":403,"adjson":"ad","data":[{"type":"ad"}]},
               {"code":401,"adjson":"ad","data":[{"type":"ad"}]}]
    cases=pairs+[(v,v) for v in unchanged]
    inputs=''.join(json.dumps(x)+'\n' for x,y in cases)
    result=subprocess.run([sys.argv[1],'-c',exprs[0]],input=inputs.encode(),stdout=subprocess.PIPE)
    assert result.returncode==0,key
    out=[json.loads(s) for s in result.stdout.splitlines()]
    assert len(out)==len(cases)
    for got,(x,y) in zip(out,cases):
        assert got==y,(key,x,y,got)
    count+=len(cases)
    checked.add(key)

answer={'type':'answer','id':9876543210123456789,'next_guide':{'title':'推荐'},'content':'广告'}
comment={'type':'comment','is_ad':True,'content':'推广','comment_id':12,'author':{'name':'广告'}}
vip={'vip_status':1,'privileges':['阅读'],'expire_time':123,'title':'会员中心'}
normal=[answer,comment,vip,{'type':'paid','is_ad':True},{'type':'read'},{'type':'common_card'},
        {'title':'广告','is_ad':0},{'target':{'metrics_area':{'text':'普通内容'}}},None,77,'ad']
def page(rows):
    return {'data':rows,'paging':{'next':'next','is_end':False},'query_info':{'count':10}}
ad={'type':'feed_advert'}
badge={'type':'common_card','common_card':{'footline':{'elements':[{'text':{'panel_text':'广告'}}]}}}
sale={'type':'common_card','common_card':{'feed_content':{'source_line':{'elements':[{'text':{'panel_text':'盐选'}}]}}}}
home='topstory/recommend'
check(home,'skipFeed',[(page([badge,sale]+normal),page([sale]+normal))])
check(home+'_v2','trimSuggest',[(page([sale]+normal),page(normal))])
for prefix,key in [('answer','skipBottom'),('article','skipBottom')]:
    mixed={'adjson':'ad','data':[answer]}
    check(f'commercial_api/{prefix}/123/bottom-v2',key,[
        ({'adjson':'ad','trace_id':'trace'},{'trace_id':'trace'}),({'adjson':'a'},{}),
        (mixed,mixed),({'adjson':[]},{'adjson':[]})])
for kind in ['articles','answers','pins']:
    check('comment_v5/'+kind+'/1/list-headers','skipBottom',[
        ({'headers':[ad,comment],'featured_comment_ad':ad,'paging':{}},{'headers':[comment],'paging':{}})])
    check(kind+'/1/comments/featured-comment-ad','skipBottom',[
        ({'adjson':'ad'},{}),({'data':[ad,comment]},{'data':[comment]}),(comment,comment)])
hot=[{'target':{'metrics_area':{'text':'合作推广'}}},{'ad':{'id':5}}]
for url,k in [('topstory/hot-lists/total','skipFeed'),('v2/topstory/hot-lists/everyone-seeing','skipFeed'),
              ('search/top_search/tabs/hot/items','skipFeed'),('search/hot_search','skipFeed')]:
    check(url,k,[(page(hot+normal),page(normal)),({'data':page(normal+hot)},{'data':page(normal)})])
check('commercial_api/app_float_layer','skipLaunch',[({'feed_egg':{},'other':3},{'other':3})])
for url,k in [('moments_v3','skipFeed'),('moments/recent','skipFeed'),('moments','skipFeed'),
              ('search_v3','skipFeed'),('search/general','skipFeed')]:
    check(url,k,[(page([ad,badge]+normal),page(normal))])
check('brand/question/1/card','skipFeed',[({'brand_card':ad},{}),({'question':answer},{'question':answer})])
for path in ['bazaar/float_window','market/popovers_v2','root/window']:
    check(path,'skipLaunch',[({'popovers':[ad,vip]},{'popovers':[vip]}),({'data':ad},{}),(vip,vip)])
for path,k in [('me/guides','trimMember'),('unlimited/go/my_card','trimMember'),('bazaar/vip_tab/header','trimMember')]:
    check(path,k,[(dict(vip,ad_banner=ad),vip),({'data':dict(vip,banners=[ad,vip])},{'data':dict(vip,banners=[vip])})])
check('search/preset_words','trimSuggest',[({'words':['a'],'history':['b']},{'words':[],'history':['b']})])
check('search/recommend_query/v2','trimSuggest',[({'recommend_queries':{'x':1}},{'recommend_queries':{}})])
def detail(q):
    return dict(answer,third_business={'related_queries':{'queries':q}})
check('answers/v2/3','trimSuggest',[(detail([1]),detail([])),(answer,answer)])
assert checked==set(args)-{"skipNextAds"}
print('PASS',count,'response fixtures,',len(args),'switches,',len(lines),'rules')

# 模拟多条复写依次命中，确认精简和普通广告相互独立。
def apply_enabled(path, enabled, data):
    for line in lines:
        if group(line) not in enabled or not re.search(line.split(' ~= /')[1].split('/ then ')[0],base+path):
            continue
        expr=json.loads(line.split('response.json.jq(')[1][:-1])
        raw=subprocess.check_output([sys.argv[1],'-c',expr],input=json.dumps(data).encode())
        data=json.loads(raw)
    return data

for feed_on in (False, True):
    for trim_on in (False, True):
        active = ({"skipFeed"} if feed_on else set()) | ({"trimSuggest"} if trim_on else set())
        expect = ([] if feed_on else [ad,badge]) + ([] if trim_on else [sale]) + normal
        assert apply_enabled(home,active,page([ad,badge,sale]+normal))==page(expect)
defaults = {key for key, value in args.items() if value=="true"}
assert apply_enabled('next-bff',defaults,page([ad,answer]))==page([answer])
assert apply_enabled('next-bff',defaults-{'skipNextAds'},page([ad,answer]))==page([ad,answer])
assert apply_enabled('commercial_api/answer/23/bottom-v2',defaults,{'adjson':'a','trace_id':2})=={'trace_id':2}
print('PASS: combined feed, optional cleanup and pagination controls')
