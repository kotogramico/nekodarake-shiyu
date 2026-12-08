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
        score = (m['steps'] > 11, m['diag'], -k)  # 短めで、ナナメ手数が少ない（=ナナメが決め手の場面がはっきり）
        if best is None or score < best[0]:
            best = (score, b, sol, g, m)
    return best[1:]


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

    # 4×4（池あり）×5：一本道の少ないものを、手数の少ない順に
    p = pool(4, (1, 3), 60)
    p = [r for r in p if r[3]['ponds'] > 0]
    p.sort(key=lambda r: (r[3]['onepath'], r[3]['diag']))
    p = p[:12]
    seen = set()
    pick = []
    for r in sorted(p, key=lambda r: r[3]['steps']):
        k = tuple(sorted(r[0].ponds))
        if k in seen: continue
        seen.add(k); pick.append(r)
        if len(pick) == 5: break
    for r in pick: add(r, None, '4×4')

    # 5×5 ×8：ナナメ手数を少なめからだんだん増やす
    p = pool(5, (2, 4), 120)
    p.sort(key=lambda r: (r[3]['diag'], r[3]['onepath']))
    idx = [int(k * (len(p) - 1) / 7 * 0.8) for k in range(8)]
    easy = pool(5, (2, 3), 30, allowed=('orth', 'bocchi'), max_empty=11)
    easy.sort(key=lambda r: (r[3]['diag'], r[3]['onepath']))
    add(easy[0], None, '5×5'); add(easy[1], None, '5×5')
    for k in idx[2:]: add(p[k], None, '5×5')

    # 6×6 ×4：のこぎり歯（最初はやさしく）
    p = pool(6, (3, 6), 50)
    p.sort(key=lambda r: (r[3]['diag'] + r[3]['onepath']))
    easy = pool(6, (3, 5), 20, allowed=('orth', 'bocchi'), max_empty=18)
    easy.sort(key=lambda r: (r[3]['diag'], r[3]['onepath']))
    add(easy[0], None, '6×6')
    for k in (3, 8, 15): add(p[k], None, '6×6')

    # 第2問を差し替え：最初の猫にタテヨコの同色ペアを置かず、ナナメのペアだけが目立つ問題にする
    # （ほかの問題が変わらないよう、別の乱数で作る）
    b, sol, g, m = make_diag_intro(random.Random(seed * 1000 + 2))
    rows, srows = encode(b, sol, g)
    out[1] = dict(id=2, n=4, stage='練習', tut='diag', rows=rows, sol=srows, m=m)

    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'puzzles.json')
    with open(path, 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    with open(path.replace('.json', '.js'), 'w') as f:
        f.write('window.PUZZLES = ' + json.dumps(out, ensure_ascii=False) + ';\n')
    for q in out:
        print(q['id'], q['stage'], q['tut'], q['m'])
        print('   ', ' '.join(q['rows']))


if __name__ == '__main__':
    main()
