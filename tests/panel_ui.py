"""Offline ChatMark sidebar tests with an in-memory Orca bridge and synthetic chats."""
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".orca" / "qa"
MOCK = r"""
const assistant = text => ({ text, role:'assistant', shortened:false })
const id = '01010101-0000-4000-8000-000000000001'
const sessions = [{ id, title:'订单消息处理与幂等策略', repo:'messaging', workspace:'main',
  agent:'Codex', kind:'chat', updatedAt:Date.now() }]
const entries = [
  {role:'user',text:'用户相同消息会被重复处理吗？'},
  assistant('## 按消息 ID 去重\n给每条消息分配稳定的标识。同一个 ID 再次到达时，返回之前处理的结果。'),
  assistant('## 重试策略\n只重试短暂故障。对超时和限流使用指数退避，重试间隔增加随机抖动。'),
  {role:'user',text:'如何测试？'},
  assistant('## 模拟同一请求重复投递\n**并发发送**两次相同请求，检查数据库只新增了一条记录。\n\n- 校验副作用次数\n- 检查返回结果一致\n\n```java\nassertEquals(1, count());\n```\n<img src="invalid" onerror="window.bad=true">')
]
const memory = new Map(), listeners = []
window.apiCalls = []
window.orca = {
  storage: {
    get:async k=>structuredClone(memory.get(k) ?? null),
    set:async (k,v)=>{memory.set(k,structuredClone(v));listeners.forEach(fn=>fn({key:k}))},
    delete:async k=>memory.delete(k),
    onDidChange(fn){listeners.push(fn);return {dispose(){}}}
  },
  files:{async saveAs({data}){ window.output=data;return {status:'saved'} }},
  plugin:{async request(name, args){
    apiCalls.push(name)
    if(name==='library.commit'){
      if((memory.get('library')?.revision ?? null)!==args.expected) return {conflict:true}
      await window.orca.storage.set('library',args.next)
      return {conflict:false}
    }
    let obj
    if(name==='sources.list') obj=sessions
    else if(name==='sources.read' && args.id===id && !window.closedSource) obj={entries, limited:true}
    else return {error:'此会话已关闭，请重新打开。'}
    return {data:btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj)))),next:null}
  }}
}
"""


class LocalPanel(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(browser, url):
    errors = []
    page = browser.new_page(viewport={"width": 335, "height": 740})
    page.set_default_timeout(3500)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
    page.add_init_script(MOCK)
    q = page.locator
    btn = lambda label: page.get_by_role("button", name=label, exact=True)
    field = lambda label: page.get_by_label(label, exact=True)
    go_back = lambda: btn("返回").click()
    count = lambda n: expect(q("#count")).to_have_text(str(n))

    def shot(name):
        expect(q("#notice")).to_be_hidden(timeout=9000)
        page.mouse.move(0, 0)
        for theme in ("dark", "light"):
            page.evaluate("t=>document.documentElement.className=t", theme)
            for w in (270, 335, 560):
                page.set_viewport_size({"width": w, "height": 740})
                for selector in ["html", "#tools", "#content", "#top"]:
                    delta = q(selector).evaluate("n=>n.scrollWidth-n.clientWidth")
                    if delta > 1:
                        errors.append((name, theme, w, selector, delta))
                if w == 335:
                    page.screenshot(path=str(OUT / f"{name}-{theme}.png"), animations="disabled")
        page.set_viewport_size({"width": 335, "height": 740})

    page.goto(url)
    count(0)
    assert page.evaluate("apiCalls") == []
    shot("empty")
    btn("选择会话").click()
    q(".session").first.click()
    expect(q(".message")).to_have_count(3)
    shot("chat")
    btn("收藏这条消息").first.click()
    count(1)
    btn("加标签").click()
    field("标签").fill("Java，重试，Java")
    field("备注").fill("面试回答需要举一个并发案例")
    btn("保存").click()
    go_back()
    q("#library").click()
    expect(q(".tag")).to_have_count(2)
    q(".open").first.click()
    expect(q(".note")).to_contain_text("并发案例")
    expect(q(".prose code")).to_contain_text("assertEquals")
    expect(q(".prose h2,.prose h3,.prose h4")).to_have_count(0)
    expect(q("img")).to_have_count(0)
    shot("detail")
    btn("回看上下文").click()
    expect(q(".match")).to_have_count(1)
    expect(q(".message")).to_have_count(5)
    btn("回到收藏夹").click()
    q(".open").first.click()
    page.evaluate("window.closedSource=true")
    btn("回看上下文").click()
    expect(q("main")).to_contain_text("此会话已关闭")
    go_back()
    expect(q(".note")).to_contain_text("并发案例")
    btn("置顶").click()
    expect(btn("取消置顶")).to_be_visible()
    go_back()
    search = q("input[type=search]")
    search.fill("not found")
    expect(q(".saved")).to_have_count(0)
    search.fill("JAVA 并发案例 assertEquals")
    expect(q(".saved")).to_have_count(1)
    btn("清空筛选").click()
    q(".open").first.click()
    btn("移除").click()
    count(0)
    btn("撤销").click()
    count(1)
    for n, (title, message) in enumerate([
        ("重试策略", "只重试短暂故障。对超时和限流使用指数退避，重试间隔增加随机抖动。"),
        ("如何保存会话状态", "将当前目标、已验证的证据和下一步动作写入工作记录，避免遗漏重要决策。")
    ], 2):
        q("#paste").click()
        field("正文").fill(message)
        field("标题").fill(title)
        field("项目").fill("messaging" if n==2 else "notebook")
        field("标签").fill("服务治理" if n==2 else "会话，笔记")
        btn("保存").click()
        count(n)
    page.keyboard.press("Escape")
    shot("library")
    q("#more").click()
    q("#export-md").click()
    assert "assertEquals" in page.evaluate("window.output")
    q("#more").click()
    q("#backup").click()
    backup = page.evaluate("window.output")
    assert len(json.loads(backup)["items"]) == 3
    page.reload()
    count(0)
    q("#more").click()
    with page.expect_file_chooser() as choose:
        q("#restore").click()
    choose.value.set_files({"name":"backup.json","mimeType":"application/json","buffer":backup.encode()})
    q("#ok").click()
    count(3)
    expect(q(".saved")).to_have_count(3)
    expect(q(".pin")).to_have_count(1)
    q("#paste").click()
    field("正文").fill("很长的收藏📝" * 5000)
    field("标题").fill("长消息")
    btn("保存").click()
    count(4)
    q("#more").click()
    q("#backup").click()
    long_backup = json.loads(page.evaluate("window.output"))
    assert long_backup["items"][-1]["text"] == "很长的收藏📝" * 5000
    q("#more").click()
    with page.expect_file_chooser() as choose:
        q("#restore").click()
    choose.value.set_files({"name":"broken.json","mimeType":"application/json","buffer":b'{"bad' })
    expect(q("#notice")).to_contain_text("JSON")
    count(4)
    q("#paste").click()
    field("正文").fill("**快速上手**\n\n这是一段正文。")
    btn("保存").click()
    count(5)
    btn("快速上手").click()
    expect(q(".reader h2")).to_have_text("快速上手")
    expect(q(".prose")).to_have_text("这是一段正文。")
    go_back()
    page.keyboard.press("/")
    expect(search).to_be_focused()
    search.fill("assertEquals")
    expect(q(".saved .preview mark")).to_have_text("assertEquals")
    search.press("ArrowDown")
    expect(q(".open").first).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(search).to_be_focused()
    search.press("Enter")
    expect(q(".prose code")).to_contain_text("assertEquals")
    go_back()
    page.keyboard.press("Escape")
    page.evaluate("""() => {
      const data = new DataTransfer()
      data.setData('text/plain','一段没有保存的笔记')
      document.body.dispatchEvent(new ClipboardEvent('paste', {bubbles:true,clipboardData:data}))
    }""")
    expect(field("正文")).to_have_value("一段没有保存的笔记")
    expect(field("标题")).to_be_focused()
    page.keyboard.press("Escape")
    expect(q("dialog")).to_be_visible()
    q("#ok").click()
    count(5)
    q("#sessions").click()
    page.evaluate("window.closedSource=false")
    q(".session").first.click()
    search.fill("库存不存在")
    expect(q(".empty")).to_be_visible()
    search.fill("抖动 超时")
    expect(q(".message")).to_have_count(1)
    expect(q(".message mark")).to_have_count(2)
    btn("粘贴更早的消息").click()
    expect(field("项目")).to_have_value("messaging")
    field("正文").fill("某条更早的回答")
    field("正文").press("Control+Enter")
    count(6)
    btn("某条更早的回答").click()
    btn("回看上下文").click()
    expect(q(".warning")).to_contain_text("未匹配")
    btn("回到收藏夹").click()
    count(6)
    assert not errors, errors
    print("Offline sidebar smoke passed, including JSON roundtrip and viewport checks.")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    handler = partial(LocalPanel, directory=str(ROOT / "panel"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as http, sync_playwright() as p:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            with p.chromium.launch(headless=True) as browser:
                run(browser, f"http://127.0.0.1:{http.server_port}/")
        finally:
            http.shutdown()
