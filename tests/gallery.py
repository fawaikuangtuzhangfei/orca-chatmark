"""Render store graphics using real panels and deterministic synthetic content."""
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

from panel_ui import LocalPanel, ROOT

ASSETS = ROOT / 'assets'
LOGO = """<svg width="100" height="100" viewBox="0 0 100 100" fill="none">
<rect width="100" height="100" rx="24" fill="#6546D8"/>
<path d="M33 20H67Q74 20 74 27V82L50 68L26 82V27Q26 20 33 20Z" fill="#FCFBFF"/>
<path d="M38 36H62M38 48H53" stroke="#6546D8" stroke-width="6" stroke-linecap="round"/>
</svg>"""
# No installed plugin, clipboard, local profiles or live sessions are accessed here.
FIXTURES = r"""
const seed = [
  ['支付超时，可以直接重试吗？','支付网关','幂等，重试',
   '先用订单号查询支付结果。超时只说明没有收到响应，扣款可能已经成功。\n\n### 安全重试的前提\n- 同一笔支付沿用同一个幂等键\n- 已成功的请求直接返回原结果\n- 状态未知时先查询，再决定是否重试\n\n### 示例\n' +
   '~'.repeat(3)+'http\nPOST /payments\nIdempotency-Key: order-1024\n'+ '~'.repeat(3)],
  ['为什么搜索结果里会出现重复段落？','知识库','检索，排查',
   '先检查切片边界，再检查召回合并。相邻文本块可能保留了同一段上下文。'],
  ['给长对话做一次交接','工作笔记','协作，提示词',
   '把目标、已经验证的结论和下一步分开写。保留关键文件的位置，删去中间尝试。'],
  ['统计每周新增订单','数据分析','SQL，报表',
   '用下单时间分组，按订单号去重。跨时区统计时，先统一业务日期。']
]
const now = Date.now()
const items = seed.map(([title,project,tags,body],i) => ({
 id:'00000000-0000-4000-8000-10000000000'+i,
 title,project,role:'assistant',tags:tags.split('，'),note:'',agent:'Codex',workspace:'main',
 sessionId:'00000000-0000-4000-8000-20000000000'+i,sessionTitle:'支付接口的异常处理',shortened:false,
 text:'## '+title+'\n'+body,created:now-i*86400000,pinned:i===0
}))
const entries = [
 {role:'user',text:'请求超时了，能直接再发一次吗？'},
 {role:'assistant',text:items[0].text},
 {role:'user',text:'怎么判断两次付款是同一笔？'},
 {role:'assistant',text:'同一笔交易在所有重试中都使用同一个幂等键。可以在发起支付前生成它，并随订单一起持久化。'},
 {role:'assistant',text:'重试前先查订单状态。如果已经支付成功，直接返回已有结果。'}
]
window.orca = {
 storage:{get:async()=>({revision:'1-2-3-4',data:{version:1,items}}),onDidChange(){return {dispose(){}}}},
 plugin:{request:async name=>{
   const obj=name==='sources.list'?
    [{id:items[0].sessionId,title:items[0].sessionTitle,repo:items[0].project,workspace:'main',agent:'Codex',updatedAt:now}]:
    {entries,limited:false}
   return {data:btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj)))),next:null}
 }}
}
"""

def render(browser, url):
    page = browser.new_page(viewport={"width":800,"height":500}, device_scale_factor=2)
    page.add_init_script(FIXTURES)
    page.goto(url)
    page.set_default_timeout(5000)
    page.set_content(f'<style>body{{margin:0}}svg{{width:128px;height:128px;display:block}}</style>{LOGO}')
    page.locator("svg").screenshot(path=ASSETS / 'icon.png', omit_background=True)
    page.set_content("""<style>
    *{box-sizing:border-box}
    body{margin:0;overflow:hidden;background:radial-gradient(ellipse at 80% 100%,#42329b,transparent 62%),#171638;color:white;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif}
    main{position:absolute;inset:0}
    section{position:absolute;left:47px;top:58px}
    .logo{display:flex;align-items:center;gap:12px;font-weight:700;font-size:28px;letter-spacing:-1px}
    svg{width:42px;height:42px}
    h1{font-size:43px;line-height:1.42;letter-spacing:-1px;margin:64px 0 20px}
    p{color:#cbc7f1;font-size:17px;line-height:1.85;margin:0}
    footer{position:absolute;left:47px;bottom:45px;color:#c6bbff;font-size:15px;letter-spacing:1px}
    iframe{position:absolute;left:424px;top:39px;border:0;width:335px;height:590px;border-radius:15px;box-shadow:0 14px 40px #0a072e55}
    </style>
    <main><section><div class=logo>""" + LOGO + """ChatMark</div>
    <h1>收藏一条回答<br>找回整段思路</h1>
    <p>按项目、标签或关键词查找<br>回看上下文，复制或导出 Markdown</p>
    </section><footer>Orca &nbsp; / &nbsp; 对话收藏夹</footer></main>
    <iframe src="./" name="a"></iframe>""")
    a = page.frame(name="a")
    a.locator('.saved').first.wait_for()
    page.screenshot(path=ASSETS / 'cover.png')
    page.screenshot(path=ROOT / '.orca/cover-preview.png',scale='css')
    page.set_viewport_size({"width":900,"height":660})
    page.evaluate("""() => {
        document.querySelector('main').remove()
        Object.assign(document.querySelector('iframe').style,{left:'58px',top:'85px',width:'372px',height:'545px'})
        const other=document.createElement('iframe')
        Object.assign(other.style,{left:'470px',top:'85px',width:'372px',height:'545px'})
        other.name='b';other.src='./';document.body.append(other)
        document.body.style.background='#e8e7f5'
        for (const [title,left] of [['从会话中选择回答',58],['打开收藏，回看上下文',470]]) {
            const label=document.createElement('b')
            label.textContent=title
            Object.assign(label.style,{position:'absolute',color:'#24203e',left:left+'px',top:'31px',fontSize:'22px'})
            document.body.append(label)
        }
    }""")
    page.frame_locator('iframe[name=b]').locator('.open').first.wait_for()
    b = page.frame(name='b')
    b.locator('.open').first.click()
    b.evaluate("document.documentElement.classList.add('dark')")
    a.locator('#sessions').click()
    a.locator('.session').click()
    a.locator('.message').first.wait_for()
    a.locator('.sub[aria-pressed]').click()
    a.locator('#content').evaluate('(el) => el.scrollTop = 0')
    page.mouse.move(0,0)
    page.screenshot(path=ASSETS / 'views.png')
    page.screenshot(path=ROOT / '.orca/views-preview.png',scale='css')
    page.close()

if __name__ == '__main__':
    ASSETS.mkdir(exist_ok=True)
    (ROOT / '.orca').mkdir(exist_ok=True)
    with ThreadingHTTPServer(('127.0.0.1',0), partial(LocalPanel,directory=str(ROOT/'panel'))) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with p.chromium.launch(headless=True) as browser:
                render(browser,f'http://127.0.0.1:{server.server_port}/')
        finally:
            server.shutdown()
