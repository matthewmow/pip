# Serves public/ with canned /api answers, so the app can be opened in a browser with no Worker,
# no database and no Claude. Used by smoke.py.   python tools/smoke/stub.py [port]
import http.server, json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
# One chat reply that exercises many express fields at once.
REPLY = {'say': 'Heads! And look at my new eyes.', 'emotion': 'happy', 'act': 'wink', 'sign': 'You 1 · Pip 0', 'look': {'x': .5, 'y': 0},
         'toss': 'coin', 'tossResult': 'heads', 'clock': {'show': True}, 'restyle': {'color': 'pink'}, 'outfit': 'party',
         'journalSaved': True, 'expectReply': True, 'reminders': [], 'cancelled': []}

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass
    def send(s, body, ctype='application/json', code=200):
        b = body.encode(); s.send_response(code); s.send_header('content-type', ctype); s.send_header('content-length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def j(s, d, code=200): s.send(json.dumps(d), code=code)
    def route(s):
        p = s.path.split('?')[0]; prof = s.headers.get('x-pip-profile', 'home')
        if p == '/api/health': return s.j({'ok': True, 'memory': True, 'auth': 'access', 'tts': False, 'speakers': [], 'version': 'v1', 'built': None, 'defaultPersonality': 'playful',
            'personalities': [{'id': 'playful', 'label': 'Playful', 'blurb': 'Warm', 'voice': {}}, {'id': 'snarky', 'label': 'Snarky', 'blurb': 'Sarcastic', 'voice': {}}]})
        if p == '/api/settings': return s.j({'settings': {'onboarded': 'done'}, 'synced': True, 'user': {'mode': 'access', 'email': 'owner@example.com', 'owner': True, 'name': ''}, 'profile': prof})
        if p == '/api/chat':
            events = [{'t': 'emotion', 'emotion': 'happy'}, {'t': 'say', 'text': REPLY['say']}, {'t': 'done', **REPLY}]
            return s.send(''.join(json.dumps(e) + '\n' for e in events), 'application/x-ndjson')
        if p == '/api/memory': return s.j({'profile': prof, 'facts': [], 'conversations': []})
        if p.startswith('/api/reminders'): return s.j({'reminders': [], 'now': 0})
        if p.startswith('/api/people'): return s.j({'members': [{'email': 'ellie@example.com', 'name': 'Ellie'}]})
        if p == '/api/weather': return s.j({'weather': None})
        if p.startswith('/api/'): return s.j({'ok': True})
        for page in ('memory', 'diary', 'journal'):
            if p == '/' + page: s.path = f'/{page}.html'
        return super().do_GET()
    do_GET = route
    def do_PUT(s): s.route()
    def do_POST(s): s.route()
    def do_PATCH(s): s.route()
    def do_DELETE(s): s.route()

http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
