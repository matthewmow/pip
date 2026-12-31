# Smoke test: opens the real app in headless Chromium against stub.py and pokes at every feature
# that can run without a microphone, failing on any page error. It catches what unit tests can't:
# a name out of scope, a missing element, a module that won't load.
#   pip install playwright && playwright install chromium
#   python tools/smoke/smoke.py
import asyncio, os, subprocess, sys, time
from playwright.async_api import async_playwright

PORT = 8797
URL = f'http://127.0.0.1:{PORT}/'
ESC = "document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"
TAP = "document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))"
STEPS = [  # (name, javascript, wait ms, optional check that must be true afterwards)
    ('chat reply with many fields', "document.getElementById('msg').value='flip a coin'; document.getElementById('chat').requestSubmit()", 3500,
     "face.clockOn === true && face.wearing === 'party' && localStorage.getItem('rf_color') === 'pink'"),
    ('clock off', "applyClock({show:false})", 300, "!face.clockOn"),
    ('outfit off', "wearOutfit(null)", 300, None),
    ('song', "playSong('jinglebells')", 2500, None),
    ('song stops on tap', TAP, 700, None),
    ('tic-tac-toe', "ttt.start()", 800, "ttt.active"),
    ('a move by voice text', "ttt.handleText('center')", 1500, None),
    ('close the game', "ttt.close()", 300, "!ttt.active"),
    ('video', "showVideo({id:'jfKfPfyJRdk',title:'x'})", 800, "!document.getElementById('video').hidden"),
    ('video off', "closeVideo()", 300, "document.getElementById('video').hidden"),
    ('dance', "void life.perform('dance')", 1500, None),
    ('hiccup', "void life.perform('hiccup')", 900, None),
    ('busy on', "document.getElementById('busyBtn').click()", 500, "localStorage.getItem('rf_busy') === 'on'"),
    ('busy off', "document.getElementById('busyBtn').click()", 500, "!localStorage.getItem('rf_busy')"),
    ('privacy on', "document.getElementById('privBtn').click()", 500, "life.asleep"),
    ('privacy off', "document.getElementById('privBtn').click()", 800, None),
    ('settings open', "document.getElementById('settingsBtn').click()", 700, "document.getElementById('peopleList').textContent.includes('Ellie')"),
    ('switch flips save at once', "document.getElementById('sounds').click()", 300, "localStorage.getItem('rf_sounds') === 'off'"),
    ('work profile', "document.querySelector('#profileSeg button[data-p=work]').click()", 900, "localStorage.getItem('rf_profile') === 'work'"),
    ('home profile', "document.querySelector('#profileSeg button[data-p=home]').click()", 900, "!localStorage.getItem('rf_profile')"),
    ('settings close', ESC, 300, "document.getElementById('settings').classList.contains('hidden')"),
    ('test tray', "document.getElementById('trayBtn').click(); document.querySelector('#exprs button[data-n=sad]').click()", 400, "face.current === 'sad'"),
    ('number key', "document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'2',bubbles:true}))", 300, "face.current === 'happy'"),
    ('follow-up info', "followInfo()", 100, None),
    ('sand toy', "openSandToy()", 2500, "sandView.active && sandView.grains > 100"),
    ('sand splash', "const c=document.getElementById('sand').getBoundingClientRect(); for (const t of ['pointerdown','pointerup']) document.getElementById('sand').dispatchEvent(new PointerEvent(t,{bubbles:true,clientX:c.left+c.width/2,clientY:c.bottom-20,pointerId:1}))", 500, None),
    ('sand away', "document.getElementById('sandClose').click()", 300, "!sandView.mode"),
    ('hourglass', "const n=Date.now(); sandView.hourglass({startAt:n-5000,endAt:n+5000,label:'t'})", 1500, "sandView.mode === 'hourglass' && sandView.grains > 20"),
    ('hourglass closes after', "", 9000, "!sandView.mode"),
]
PAGES = ['memory', 'diary', 'journal']

async def main():
    here = os.path.dirname(os.path.abspath(__file__))
    server = subprocess.Popen([sys.executable, os.path.join(here, 'stub.py'), str(PORT)])
    time.sleep(1)
    errs = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
            pg = await b.new_page(viewport={'width': 390, 'height': 760})
            pg.on('pageerror', lambda e: errs.append('page error: ' + str(e)))
            pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
            await pg.goto(URL); await pg.wait_for_timeout(2500)
            await pg.mouse.click(200, 300); await pg.wait_for_timeout(1200)
            for name, js, wait, check in STEPS:
                n = len(errs)
                try: await pg.evaluate(js)
                except Exception as e: errs.append(f'{name}: {str(e)[:300]}')
                await pg.wait_for_timeout(wait)
                if check and len(errs) == n:
                    try:
                        if not await pg.evaluate(check): errs.append(f'{name}: expected {check}')
                    except Exception as e: errs.append(f'{name}: check failed: {str(e)[:200]}')
                print(('FAIL ' if len(errs) > n else 'ok   ') + name)
            for page in PAGES:
                n = len(errs)
                await pg.goto(URL + page); await pg.wait_for_timeout(900)
                print(('FAIL ' if len(errs) > n else 'ok   ') + page + ' page')
            await b.close()
    finally:
        server.terminate()
    for e in errs: print('  ' + e[:400])
    print(f'{len(errs)} problem(s)')
    sys.exit(1 if errs else 0)

asyncio.run(main())
