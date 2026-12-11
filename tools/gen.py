#!/usr/bin/env python3
"""ネコだらけ 問題生成器（試遊版）
答えを作る → 最初の猫を1匹ずつ取り除く（人の推理だけで解ける間だけ）→ 指標で選ぶ。
出力: ../puzzles.json と ../puzzles.js（アプリはjsを読む）
使い方: python3 gen.py [seed]
"""
import json, random, sys, os

DIRS = [(0, 1, False), (1, 0, False), (1, 1, True), (1, -1, True)]


class Board:
    def __init__(self, n, ponds):
        self.n = n
        self.ponds = set(ponds)
        self.cells = [i for i in range(n * n) if i not in self.ponds]
        self.triples = []  # (a,b,c,diag)
        for r in range(n):
            for c in range(n):
                for dr, dc, dg in DIRS:
                    pts = [(r + k * dr, c + k * dc) for k in range(3)]
                    if all(0 <= y < n and 0 <= x < n and y * n + x not in self.ponds for y, x in pts):
                        self.triples.append((*[y * n + x for y, x in pts], dg))
        self.tri_of = {i: [] for i in range(n * n)}
        for t in self.triples:
            for k in range(3):
                self.tri_of[t[k]].append(t)
        self.nb = {}
        for i in self.cells:
            r, c = divmod(i, n)
            lst = []
            for dr in (-1, 0, 1):
                for dc in (-1, 0, 1):
                    if dr == dc == 0:
                        continue
                    y, x = r + dr, c + dc
                    if 0 <= y < n and 0 <= x < n and y * n + x not in self.ponds:
                        lst.append(y * n + x)
            self.nb[i] = lst

    def connected(self):
        if not self.cells:
            return False
        n = self.n
        seen = {self.cells[0]}
        st = [self.cells[0]]
        while st:
            i = st.pop()
            r, c = divmod(i, n)
            for y, x in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                j = y * n + x
                if 0 <= y < n and 0 <= x < n and j not in self.ponds and j not in seen:
                    seen.add(j)
                    st.append(j)
        return len(seen) == len(self.cells)

    # ---- 答えを作る ----
    def ok_at(self, v, i):
        for a, b, c, _ in self.tri_of[i]:
            if v[a] and v[a] == v[b] == v[c]:
                return False
        for j in [i] + self.nb[i]:
            if v[j] and all(v[k] for k in self.nb[j]) and not any(v[k] == v[j] for k in self.nb[j]):
                return False
        return True

    def random_solution(self, rng):
        v = [0] * (self.n * self.n)
        order = self.cells
        cnt = [0]

        def bt(k):
            cnt[0] += 1
            if cnt[0] > 20000:
                return False
            if k == len(order):
                return True
            i = order[k]
            for col in rng.sample([1, 2], 2):
                v[i] = col
                if self.ok_at(v, i) and bt(k + 1):
                    return True
            v[i] = 0
            return False

        return v if bt(0) else None

    # ---- 推理 ----
    def why_bad(self, v, i, col, allowed):
        """i に col を置くと即違反になる理由（許された推理の中で）。なければ None"""
        best = None
        for a, b, c, dg in self.tri_of[i]:
            others = [x for x in (a, b, c) if x != i]
            if v[others[0]] == col and v[others[1]] == col:
                kind = 'diag' if dg else 'orth'
                if kind not in allowed:
                    continue
                sub = 'sandwich' if b == i else 'pair'
                cand = (0 if kind == 'orth' else 1, kind, sub, others)
                if best is None or cand[0] < best[0]:
                    best = cand
        if best:
            return best[1:]
        if 'bocchi' in allowed:
            for x in self.nb[i]:
                if v[x] and v[x] != col and not any(v[k] == v[x] for k in self.nb[x]) \
                        and all(v[k] for k in self.nb[x] if k != i):
                    return ('bocchi', 'other', [x])
            if all(v[k] for k in self.nb[i]) and not any(v[k] == col for k in self.nb[i]):
                return ('bocchi', 'self', list(self.nb[i]))
        return None

    def deductions(self, v, allowed):
        out = []
        for i in self.cells:
            if v[i]:
                continue
            bw = self.why_bad(v, i, 1, allowed)
            bb = self.why_bad(v, i, 2, allowed)
            if bw and not bb:
                out.append((i, 2, bw))
            elif bb and not bw:
                out.append((i, 1, bb))
        return out

    def solve(self, givens, allowed=('orth', 'diag', 'bocchi')):
        v = list(givens)
        m = dict(steps=0, diag=0, bocchi=0, onepath=0, first=None, corner_bocchi=0)
        rank = {'orth': 0, 'bocchi': 1, 'diag': 2}
        n = self.n
        corners = {0, n - 1, n * (n - 1), n * n - 1}
        while True:
            ds = self.deductions(v, allowed)
            if not ds:
                break
            if len(ds) == 1:
                m['onepath'] += 1
            ds.sort(key=lambda d: rank[d[2][0]])
            i, col, why = ds[0]
            v[i] = col
            m['steps'] += 1
            if why[0] == 'diag':
                m['diag'] += 1
            if why[0] == 'bocchi':
                m['bocchi'] += 1
                if why[1] == 'other' and why[2][0] in corners:
                    m['corner_bocchi'] += 1
            if m['first'] is None:
                m['first'] = why[0]
        solved = all(v[i] for i in self.cells)
        return solved, m


def make(n, npond, rng, allowed=('orth', 'diag', 'bocchi'), min_empty=0, max_empty=99):
    for _ in range(200):
        ponds = rng.sample(range(n * n), npond) if npond else []
        b = Board(n, ponds)
        if not b.connected():
            continue
        sol = b.random_solution(rng)
        if not sol:
            continue
        givens = list(sol)
        order = list(b.cells)
        rng.shuffle(order)
        empties = 0
        for i in order:
            if empties >= max_empty:
                break
            g2 = list(givens)
            g2[i] = 0
            ok, _ = b.solve(g2, allowed)
            if ok:
                givens = g2
                empties += 1
        if empties < min_empty:
            continue
        ok, m = b.solve(givens)
        assert ok
        m['empty'] = empties
        m['givens'] = len(b.cells) - empties
        m['ponds'] = npond
        return b, sol, givens, m
    return None


def orth_pairs(b, v):
    n = b.n
    cnt = 0
    for i in b.cells:
        r, c = divmod(i, n)
        for j in ((r, c + 1), (r + 1, c)):
            if j[0] < n and j[1] < n:
                k = j[0] * n + j[1]
                if k in b.nb[i] and v[i] and v[i] == v[k]:
                    cnt += 1
    return cnt


def diag_pairs(b, v):
    n = b.n
    cnt = 0
    for i in b.cells:
        r, c = divmod(i, n)
        for j in ((r + 1, c + 1), (r + 1, c - 1)):
            if 0 <= j[0] < n and 0 <= j[1] < n:
                k = j[0] * n + j[1]
                if v[i] and v[i] == v[k]:
                    cnt += 1
    return cnt


def make_diag_intro(rng):
    """第2問用：最初の猫にタテヨコの同色ペアがなく、ナナメのペアがある。
    最初の一手はナナメでしか決まらず、タテヨコだけでは解けない。ぼっちは使わない。"""
    best = None
    for _ in range(4000):
        b = Board(4, [])
        sol = b.random_solution(rng)
        k = rng.randint(5, 7)
        cells = rng.sample(b.cells, k)
        g = [0] * 16
        for i in cells:
            g[i] = sol[i]
        if orth_pairs(b, g) or diag_pairs(b, g) != 1:
            continue
        ok, m = b.solve(g, ('orth', 'diag'))
        if not ok or m['first'] != 'diag' or b.solve(g, ('orth',))[0]:
            continue
        ok2, m2 = b.solve(g)
        if m2['bocchi']:
            continue
        m['empty'] = 16 - k; m['givens'] = k; m['ponds'] = 0
        score = (m['onepath'], m['steps'] > 10, m['diag'], -k)  # 練習なので一本道が少なく、短めで、ナナメ手数が少ない
        if best is None or score < best[0]:
            best = (score, b, sol, g, m)
    return best[1:]


def make_bocchi_practice(rng):
    """ぼっちの2問目の練習：池なし4×4。ぼっちが決め手の手が2つ以上あり、できれば最初の一手もぼっち。
    ナナメは使わない（タテヨコとぼっちだけで解ける）。短く、一本道は少なく。"""
    best = None
    for _ in range(3000):
        r = make(4, 0, rng, allowed=('orth', 'bocchi'), min_empty=6, max_empty=9)
        if not r:
            continue
        b, sol, g, m = r
        if m['bocchi'] < 2 or m['diag']:
            continue
        if b.solve(g, ('orth',))[0]:
            continue
        score = (m['onepath'], m['first'] != 'bocchi', -m['bocchi'], m['steps'])
        if best is None or score < best[0]:
            best = (score, r)
    return best[1]


def encode(b, sol, givens):
    n = b.n
    ch = {0: '.', 1: 'W', 2: 'B'}
    rows, srows = [], []
    for r in range(n):
        rr, ss = '', ''
        for c in range(n):
            i = r * n + c
            if i in b.ponds:
                rr += 'P'; ss += 'P'
            else:
                rr += ch[givens[i]]; ss += ch[sol[i]]
        rows.append(rr); srows.append(ss)
    return rows, srows


def main():
    seed = int(sys.argv[1]) if len(sys.argv) > 1 else 7
    rng = random.Random(seed)
    out = []

    def add(res, tut=None, stage=''):
        b, sol, givens, m = res
        rows, srows = encode(b, sol, givens)
        out.append(dict(id=len(out) + 1, n=b.n, stage=stage, tut=tut, rows=rows, sol=srows, m=m))

    # 第1問：タテヨコの3匹並びだけで解ける（ナナメなし・ぼっちなし）
    while True:
        r = make(4, 0, rng, allowed=('orth',), min_empty=5, max_empty=5)
        if r and r[3]['diag'] == 0 and r[3]['bocchi'] == 0:
            add(r, 'line', '練習'); break
    # 第2問：ナナメが必要
    while True:
        r = make(4, 0, rng, allowed=('orth', 'diag'), min_empty=7, max_empty=7)
        if not r: continue
        b, sol, g, m = r
        if not b.solve(g, ('orth',))[0] and m['bocchi'] == 0:
            add(r, 'diag', '練習'); break
    # 第3問：角のぼっちが決め手（ひっかけ）
    while True:
        r = make(4, 0, rng, min_empty=7, max_empty=9)
        if not r: continue
        b, sol, g, m = r
        if not b.solve(g, ('orth', 'diag'))[0] and m['corner_bocchi'] >= 1:
            add(r, 'bocchi', '練習'); break
    # 第4問：池
    while True:
        r = make(4, 2, rng, allowed=('orth',), min_empty=6, max_empty=6)
        if r and r[3]['diag'] == 0 and r[3]['bocchi'] == 0:
            add(r, 'pond', '練習'); break

    def pool(n, prange, cnt, **kw):
        res = []
        while len(res) < cnt:
            r = make(n, rng.randint(*prange), rng, **kw)
            if r:
                res.append(r)
        return res

    # 難しさの目安（試遊ログより：止まる原因は「一本道」と「ぼっち」が大きく、ナナメは小さい）
    def score(m):
        return 2 * m['onepath'] + 2 * m['bocchi'] + 0.5 * m['diag'] + 0.1 * m['steps']

    def spread(cands, cnt, lo, hi):
        """やさしい順に並べ、lo〜hi の位置から等間隔に cnt 問選ぶ（盤面がかぶるものは飛ばす）"""
        cands = sorted(cands, key=lambda r: score(r[3]))
        res, used = [], set()
        for k in range(cnt):
            j = int((lo + (hi - lo) * k / max(1, cnt - 1)) * (len(cands) - 1))
            while j < len(cands) and (tuple(sorted(cands[j][0].ponds)), tuple(cands[j][2])) in used:
                j += 1
            r = cands[min(j, len(cands) - 1)]
            used.add((tuple(sorted(r[0].ponds)), tuple(r[2])))
            res.append(r)
        return res

    # 4×4（池あり）×5：最初の2問はぼっちなし・一本道少なめ。そこから少しずつ
    p = [r for r in pool(4, (1, 3), 200) if r[3]['ponds'] > 0]
    first = spread([r for r in p if r[3]['bocchi'] == 0 and r[3]['onepath'] <= 2], 2, 0.0, 0.3)
    rest = spread([r for r in p if r[3]['bocchi'] <= 2 and r[3]['onepath'] <= 3 and r not in first], 3, 0.4, 0.8)
    for r in first + rest: add(r, None, '4×4')

    # 5×5 ×8：最初の2問は最初の猫を多めにしてやさしく（ぼっち1手まで）。そのあと6問を難しさ順に
    easy = pool(5, (2, 3), 40, allowed=('orth', 'bocchi'), max_empty=11)
    easy = spread([r for r in easy if r[3]['bocchi'] <= 1], 2, 0.0, 0.2)
    p = [r for r in pool(5, (2, 4), 200) if r[3]['onepath'] <= 6]
    # 試遊ログ（友達）：第12→13問で難しさが倍以上に跳ねて違反が増えた → いちばんやさしい側から選んで段差を小さく
    for r in easy + spread(p, 6, 0.0, 0.8): add(r, None, '5×5')

    # 6×6 ×4：のこぎり歯。最初はやさしく戻し、そこから上げる
    easy = pool(6, (3, 5), 30, allowed=('orth', 'bocchi'), max_empty=18)
    easy = spread([r for r in easy if r[3]['bocchi'] <= 1], 1, 0.0, 0.0)
    p = [r for r in pool(6, (3, 6), 80) if r[3]['onepath'] <= 6]
    for r in easy + spread(p, 3, 0.0, 0.75): add(r, None, '6×6')

    # 第2問を差し替え：最初の猫にタテヨコの同色ペアを置かず、ナナメのペアだけが目立つ問題にする
    # （ほかの問題が変わらないよう、別の乱数で作る）
    b, sol, g, m = make_diag_intro(random.Random(seed * 1000 + 2))
    rows, srows = encode(b, sol, g)
    out[1] = dict(id=2, n=4, stage='練習', tut='diag', rows=rows, sol=srows, m=m)

    # ぼっちの練習をもう1問（第3問のあと）。試遊でぼっちの違反が多かったため
    b, sol, g, m = make_bocchi_practice(random.Random(seed * 1000 + 4))
    rows, srows = encode(b, sol, g)
    out.insert(3, dict(id=0, n=4, stage='練習', tut=None, rows=rows, sol=srows, m=m))
    for k, q in enumerate(out):
        q['id'] = k + 1

    # 追加問題（ハートと稲妻・隠れた池）：make_extra.py が作った extra.json を後ろにつなげる
    # 続き（第29〜200問）：make_more.py が作った more.json、第201〜500問：make_rand.py が作った rand.json
    for fn in ('extra.json', 'more.json', 'rand.json'):
        extra = os.path.join(os.path.dirname(os.path.abspath(__file__)), fn)
        if os.path.exists(extra):
            for q in json.load(open(extra, encoding='utf-8')):
                q['id'] = len(out) + 1
                out.append(q)

    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'puzzles.json')
    for q in out:
        m = q['m']
        if 'score' not in m:
            m['score'] = round(2 * m['onepath'] + 2 * m['bocchi'] + 0.5 * m['diag'] + 0.1 * m['steps'], 1)
    with open(path, 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    with open(path.replace('.json', '.js'), 'w') as f:
        f.write('window.PUZZLES = ' + json.dumps(out, ensure_ascii=False) + ';\n')
    for q in out:
        print(q['id'], q['stage'], q['tut'], q['m'])
        print('   ', ' '.join(q['rows']))


if __name__ == '__main__':
    main()
