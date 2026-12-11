#!/usr/bin/env python3
"""第201〜500問（設計書の「ランダム」）を作る → tools/rand.json
gen.py が more.json（第29〜200問）のあとにつなげる。第1〜200問は変えない。
使い方: python3 make_rand.py

種類は4つ。10問ごとに「3・3・2・2」問ずつ、どの種類を多くするかは毎回入れかえる。
  大きい池   7×7〜8×8 の正方形に池をいくつか
  変形       くねくね・でこぼこ・かさね
  印         ハートと稲妻（最初の猫1匹）。正方形か変形
  隠れた池   1〜2つ。正方形か変形
10問ごとに「やさしい3・ふつう4・むずかしい3」。並べ方の決まり（設計書）：
  ・同じ種類は続けて2回まで
  ・むずかしい問題のすぐあとは、やさしい問題
"""
import json, os, random, sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.normpath(os.path.join(HERE, '..', '..', 'ジェネレーター'))
sys.path.insert(0, GEN)
import make  # noqa: E402
import verify  # noqa: E402

SHAPES = ('くねくね', 'でこぼこ', 'かさね')
KINDS = ('大きい池', '変形', '印', '隠れた池')
LEVELS = ('やさしい', 'ふつう', 'むずかしい')
FIRST, LAST = 201, 500


def job(kind, block, rng):
    late = block >= 35  # 第351問からは少し大きめ
    if kind == '大きい池':
        return ('正方形', ('square', 7, 8), (2, 5), -1, rng.randrange(1 << 30), {})
    if kind == '変形':
        return (rng.choice(SHAPES), ('auto',), (0, 2), -1, rng.randrange(1 << 30), {})
    if kind == '印':
        mode = dict(marks=True)
        if rng.random() < 0.4:
            return (rng.choice(SHAPES), ('auto',), (0, 1), 1, rng.randrange(1 << 30), mode)
        return ('正方形', ('square', 5 if not late else 6, 7), (0, 2), 1, rng.randrange(1 << 30), mode)
    mode = dict(hidden=(1, 2))
    if rng.random() < 0.3:
        return (rng.choice(SHAPES), ('auto',), (0, 1), -1, rng.randrange(1 << 30), mode)
    return ('正方形', ('square', 5 if not late else 6, 7), (0, 2), -1, rng.randrange(1 << 30), mode)


def cells_of(r):
    return len(''.join(r['rows']).replace('#', '').replace('P', ''))


def density(r):
    return r['m']['score'] / cells_of(r)


def ok_order(seq, tail):
    s = tail + seq
    for i in range(len(tail), len(s)):
        if i >= 2 and s[i]['kind'] == s[i - 1]['kind'] == s[i - 2]['kind']:
            return False
        if i >= 1 and s[i - 1]['level'] == 'むずかしい' and s[i]['level'] != 'やさしい':
            return False
    return True


def order(pick, tail, rng):
    """決まりを守る並びを探す（しらみつぶし）。やさしい順に試すので、だいたい やさしい→むずかしい の流れになる。
    どうしても無理なとき（むずかしいが多すぎるなど）は「むずかしいのあとは、むずかしい以外」までゆるめる"""
    base = sorted(pick, key=density)

    def dfs(seq, rest, strict):
        if not rest:
            return seq
        for r in rest:
            s = tail + seq + [r]
            i = len(s) - 1
            if i >= 2 and s[i]['kind'] == s[i - 1]['kind'] == s[i - 2]['kind']:
                continue
            if i >= 1 and s[i - 1]['level'] == 'むずかしい' and (r['level'] != 'やさしい' if strict else r['level'] == 'むずかしい'):
                continue
            got = dfs(seq + [r], [x for x in rest if x is not r], strict)
            if got:
                return got
        return None

    seq = dfs([], base, True) or dfs([], base, False)
    if not seq:
        raise RuntimeError('並べ方が見つからない')
    return seq


def main():
    rng = random.Random(20101)
    seen = set()
    p = os.path.join(HERE, '..', 'puzzles.json')
    seen |= {make.key_of(q) for q in json.load(open(p, encoding='utf-8')) if q['id'] < FIRST}
    out, tail = [], []
    with Pool() as P:
        for block in range(FIRST // 10, LAST // 10):
            first = block * 10 + 1
            quota = [3, 3, 2, 2]
            rng.shuffle(quota)
            quota = dict(zip(KINDS, quota))
            # どの種類のどの難しさを何問にするか（やさしい3・ふつう4・むずかしい3 を種類に配る）
            levels = ['やさしい'] * 3 + ['ふつう'] * 4 + ['むずかしい'] * 3
            rng.shuffle(levels)
            slots = []
            for k in KINDS:
                for _ in range(quota[k]):
                    slots.append((k, levels.pop()))
            cands = {k: [] for k in KINDS}
            jobs = [(k, job(k, block, rng)) for k in KINDS for _ in range(14 * quota[k])]
            res = P.map(make.worker, [j for _, j in jobs])
            for (k, _), r in zip(jobs, res):
                if not r or r['qa']['answers'] != 1:
                    continue
                if r.get('hidden') and (r['m']['pond'] < r['hidden'] or r['m']['nopond'] > 2):
                    continue
                key = make.key_of(r)
                if key in seen:
                    continue
                seen.add(key)
                r['kind'] = k
                r['level'] = make.level_name(r['m'], cells_of(r))
                cands[k].append(r)
            pick = []
            for k, lv in slots:
                pool = [r for r in cands[k] if r not in pick]
                same = sorted([r for r in pool if r['level'] == lv], key=density)
                if same:
                    pick.append(same[len(same) // 2])
                    continue
                # その難しさが無ければ、同じ種類のいちばん近いもの
                near = {'やさしい': 0.2, 'ふつう': 0.45, 'むずかしい': 0.75}[lv]
                pool.sort(key=lambda r: abs(density(r) - near))
                pick.append(pool[0])
                pick[-1]['level'] = make.level_name(pick[-1]['m'], cells_of(pick[-1]))
            seq = order(pick, tail[-2:], rng)
            for r in seq:
                q = dict(stage=r['shape'], tut=None, rows=r['rows'], sol=r['sol'], m=r['m'])
                for f in ('hidden', 'marks', 'swap'):
                    if r.get(f):
                        q[f] = r[f]
                q['n'] = max(len(q['rows']), len(q['rows'][0]))
                e = verify.check(q)
                assert not e, (e, q)
                out.append(q)
            tail = seq
            print(f'第{first}〜{first + 9}問:', ' '.join(f"{r['kind'][0]}{r['level'][0]}" for r in seq), flush=True)
    with open(os.path.join(HERE, 'rand.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    print(len(out), '問')


if __name__ == '__main__':
    main()
