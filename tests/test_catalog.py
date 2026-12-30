from pathlib import Path
import json, re, subprocess, sys

source=(Path(__file__).resolve().parents[1]/'Plugins/Bilibili-Plus.lpx').read_text("utf8")
native=[s for s in source.splitlines() if ' ~= /' in s]
flags=re.findall(r'^(\w+) = switch,true,',source,re.M)
assert len(flags)==len(set(flags))==19
for key in flags:
    assert any(('$'+'{'+key+'}') in line for line in native)
checks=0
def rules(url):
    return [s for s in native if re.search(s.split(' ~= /')[1].split('/ then ')[0],url)]
def cases(url,key,samples):
    global checks
    lines=[s for s in rules(url) if ('{'+key+'}') in s]
    assert len(lines)==1,(url,key)
    expr=json.loads(lines[0].split('response.json.jq(')[1][:-1])
    for x in [None,[],{'code':-1,'data':{'items':[{'is_ad':1}]}},{'unexpected':'ok'}]:
        samples.append((x,x))
    inp=''.join(json.dumps(x)+'\n' for x,y in samples).encode()
    out=subprocess.check_output([sys.argv[1],'-c',expr],input=inp)
    assert [y for x,y in samples]==[json.loads(s) for s in out.splitlines()],(key,out[:440])
    checks+=len(samples)

live='https://api.live.bilibili.com/xlive/app-interface/v2/'
app='https://app.bilibili.com/x/v2/'
room={'roomid':1234567890123456789,'show_ad_icon':0,'ad_transparent_content':{},'title':'广告设计','live_status':1}
normal=[room,{'is_ad':'0','ad_transparent_content':'  '},{'ad_transparent_content':'{}'},None,{'unknown':2}]
ads=[{'is_ad':1},{'is_ad':True},{'show_ad_icon':'1'},{'ad_transparent_content':{'creative_id':66}},
     {'ad_transparent_content':'{"creative_id":"10"}'}]
def items(data):
    return {'code':0,'data':{'list':data,'has_more':True}}
cases(live+'room/recList?page=2','liveAds',[(items(normal+ads),items(normal))])
def feed(data):
    return {'data':{'card_list':[{'card_data':{'small_card_v1':a}} for a in data]+[{'card_data':{'unknown':ads}}]}}
cases(live+'index/feed','liveAds',[(feed(ads+normal),feed(normal)),(feed(normal),feed(normal))])
benefits={'vip':{'status':1,'due_date':1790100000000,'vip_section':{'status':1}},
          'vip_label':{'text':'年度大会员'},'mid':1234567890123456789,'name':'开通会员'}
menu=[{'title':'会员中心','uri':'bilibili://vip'},{'title':'我的大会员','uri':'bilibili://vip'},
      {'title':'大会员权益','url':'bilibili://vip/perks'},{'title':'我的钱包'},None]
promo={'title':'续费大会员','button':{'title':'会员中心','uri':'bilibili://vip'}}
def mine(entries):
    return {'code':0,'data':dict(benefits,sections_v2=[{'items':entries}])}
raw=mine(menu+[promo])
raw['data'].update(vip_section=promo,vip_section_v2={'title':'开通大会员'},modular_vip_section=promo)
raw['data']['sections_v2'][0]['vip_section_v2']=promo
entry={'data':{'vip_section':{'title':'会员中心','uri':'bilibili://vip'},'vip':{'status':0}}}
for path in ['account/mine','account/mine/ipad?x=1']:
    cases(app+path,'memberPromo',[(raw,mine(menu)),(entry,entry),(mine(menu),mine(menu))])
keep=[{'type':20,'button_metas':[{'text':'分享给朋友'}]},{'type':1,'button_metas':[{'text':'助TA必火'}]},None]
promos=[{'type':20,'button_metas':[{'text':'助TA必火'}]},{'type':20,'button_metas':[{'link':'https://cm.bilibili.com/fly-h5?a=1'}]}]
def story(data):
    return items([{'card_goto':'vertical_pgc','share_bottom_button':data},{'card_goto':'vertical_live'}])
for path in ['feed/index/story','feed/index/relate/story']:
    cases(app+path,'storyPromo',[(story(keep+promos),story(keep)),(story(keep),story(keep))])
cases(app+'search/defaultwords','defaultWords',[({'data':[{'keyword':'推广'}]},{'data':[]}),
    ({'data':{'items':['a'],'keyword':'b','history':[1]}},{'data':{'items':[],'keyword':'','history':[1]}})])
for suffix in ['room/recListExtra','index/feed/extra','room/getInfoByRoom','room/play','danmaku','gift/send']:
    assert not rules(live+suffix)
for suffix in ['account/myinfo','account/mine/other','account/vip','account/balance','player/playurl','search/suggest','reply/add','dm/view']:
    assert not rules(app+suffix)
for path in ['https://api.live.bilibili.com/xlive/app-room/v1/index/getInfoByRoom',
             'https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo',
             'https://api.bilibili.com/x/vip/privilege','https://api.bilibili.com/pgc/player/web/playurl',
             'https://api.bilibili.com/x/player/wbi/playurl','https://api.bilibili.com/x/vip/ads/materials/report',
             'https://api.live.bilibili.com.invalid/xlive/app-interface/v2/index/feed']:
    assert not rules(path)
assert set(source.split('hostname = ')[1].strip().split(', '))=={
    'app.bilibili.com','grpc.biliapi.net','app.biliapi.com','app.biliapi.net',
    'api.live.bilibili.com','api.bilibili.com','api.biliapi.net'}
def page(rows):
    return {'code':0,'result':{'modules':rows,'next_cursor':42,'has_more':True}}
def module(style,entries):
    return {'style':style,'module_id':1283,'items':entries}
normal=[{'link':'bilibili://bangumi/play/ep1','season_id':1234567890123456789},
        {'link':'https://www.bilibili.com/blackboard/event','title':'广告设计'},
        {'title':'会员中心','blink':'bilibili://vip','ad_info':{'creative_id':'0'}},
        {'title':'历史记录','show_ad_icon':0,'ad_info':{}},None,{},'unknown',
        {'uri':'https://cm.bilibili.com.not-ad.test/'},{'blink':'bilibili://address'},
        {'jump_url':'https://www.bilibili.com/?redirect=https://cm.bilibili.com/'}]
paid=[{'is_ad':True},{'show_ad_icon':'1'},{'type':'ad_inline'},{'goto':'ad'},
      {'link':'https://cm.bilibili.com/foo'},{'blink':'bilibili://ad/1'},
      {'ad_info':{'creative_id':'96'}},{'jump_url':'https://cm.bilibili.com?i=1'}]
def samples():
    fixed=[None,{'style':'tip','title':'更新提醒'},module('banner',[]),{'items':None}]
    out=[(page(fixed),page(fixed)),(page([{'is_ad':1}]),page([]))]
    for style in ['banner_v2','function','tip','grid']:
        before=[module(style,paid+normal),module(style,paid)]+fixed
        out.append((page(before),page([module(style,normal)]+fixed)))
    for x in [{'result':{'modules':'abc'}},{'result':3},{'data':{'modules':paid}},
              {'code':-401,'result':{'modules':[module('banner',paid)]}}]:
        out.append((x,x))
    return out
for host in ['api.bilibili.com','api.biliapi.net']:
    base='https://'+host+'/'
    for path,key in [('pgc/page/bangumi','bangumiAds'),('pgc/page/cinema/tab','cinemaAds'),
                     ('x/vip/ads/materials','materialAds')]:
        matched=rules(base+path+'?foo=1')
        assert len(matched)==1 and '{'+key+'}' in matched[0]
        assert ' == "GET"' in matched[0] and 'POST' not in matched[0] and 'status} == 200' in matched[0]
        assert rules('https://'+host+':443/'+path+'/')==matched
        assert not rules(base+path+'/report') and not rules('https://'+host+'.test/'+path)
        assert not rules('https://app.bilibili.com/'+path)
        if key!='materialAds':
            cases(base+path,key,samples())
    empty={'code':-404,'message':'-404','ttl':1,'data':None}
    cases(base+'x/vip/ads/materials','materialAds',[
        ({'code':0,'data':{'ad':1}},empty),({'code':0,'data':[1]},empty),(empty,empty),({'code':0},{'code':0})])
    for p in ['pgc/player/api/playurl','pgc/view/app/season','x/vip/privilege','x/vip/ads/materials/report',
              'x/v2/dm/view','x/v2/dm/seg.so','x/v2/reply','x/v2/feed/index','x/player/wbi/playurl']:
        assert not rules(base+p)

print('PASS',checks,'response cases, protected routes and existing scripts, switches:',len(flags))
