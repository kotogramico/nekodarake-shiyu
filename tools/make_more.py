#!/usr/bin/env python3
"""試遊版の続き（第29〜200問）を、設計書のステージ構成の順に作る → tools/more.json
gen.py が extra.json（第23〜28問）のあとにつなげる。
使い方: python3 make_more.py

  第29〜60問   正方形（5×5〜7×7・池あり）
  第61〜100問  正方形が中心。くねくね・でこぼこ・かさねをだんだん増やす（最初の変形に案内）
  第101〜130問 ハートと稲妻（猫1匹から）
  第131〜160問 隠れた池（1つ → 2つ）
  第161〜200問 ぜんぶ混ぜる（8×8まで）
10問ごとに「やさしい3・ふつう4・むずかしい3」をやさしい順に並べる（のこぎり歯）。
"""
import json, os, random, sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.normpath(os.path.join(HERE, '..', '..', 'ジェネレーター'))
sys.path.insert(0, GEN)
import make  # noqa: E402
import verify  # noqa: E402

SHAPES = ('くねくね', 'でこぼこ', 'かさね')


def square(lo, hi):
    return ('正方形', ('square', lo, hi))


def job_for(block, rng):
    """第(block*10+1)問あたりの1候補の作り方 → make.worker に渡す job"""
    start = block * 10 + 1
    mode = {}
    if start < 61:
        name, spec = square(5, 6 if start < 45 else 7)
        ponds = (1, 3)
    elif start < 101:
        ratio = 0.1 + 0.4 * (start - 61) / 40  # 変形の割合 1割 → 5割
        if rng.random() < ratio:
            name, spec, ponds = rng.choice(SHAPES), ('auto',), (0, 2)
        else:
            name, spec = square(5, 7)
            ponds = (1, 3)
    elif start < 131:
        mode = dict(marks=True, ease=[.3, .45, .6, .7])  # 印を少し多めに残して、やさしいものも出す
        if rng.random() < 0.25:
            name, spec, ponds = rng.choice(SHAPES), ('auto',), (0, 1)
        else:
            name, spec = square(4 if start < 111 else 5, 6)
            ponds = (0, 2)
    elif start < 161:
        mode = dict(hidden=(1, 1) if start < 146 else (1, 2))
        if rng.random() < 0.25:
            name, spec, ponds = rng.choice(SHAPES), ('auto',), (0, 1)
        else:
            name, spec = square(5, 6)
            ponds = (0, 2)
    else:
        x = rng.random()
        mode = dict(marks=True) if x < 0.2 else dict(hidden=(1, 2)) if x < 0.4 else {}
        if rng.random() < 0.4:
            name, spec, ponds = rng.choice(SHAPES), ('auto',), (0, 2)
        else:
            name, spec = square(5, 8 if not mode.get('marks') else 7)
            ponds = (1, 4) if not mode else (0, 2)
    keep = 1 if mode.get('marks') else -1
    return (name, spec, ponds, keep, rng.randrange(1 << 30), mode)


def density(r):
    cells = len(''.join(r['rows']).replace('#', '').replace('P', ''))
    return r['m']['score'] / cells


def main():
    rng = random.Random(2900)
    rng2 = random.Random(2901)  # やさしい変形用（正方形の問題が変わらないよう別の乱数）
    path = os.path.join(HERE, '..', 'puzzles.json')
    seen = set()
    for f in ('puzzles.json',):
        p = os.path.join(HERE, '..', f)
        if os.path.exists(p):
            seen |= {make.key_of(q) for q in json.load(open(p, encoding='utf-8')) if q['id'] <= 28}  # 第29問以降は自分が作るもの
    out = []
    want = {'やさしい': 3, 'ふつう': 4, 'むずかしい': 3}
    with Pool() as P:
        for block in range(2, 20):  # 第21〜200 のうち、第29問から
            first = block * 10 + 1
            n_need = 10 if first > 29 else 2  # 第21〜30 のブロックは第29・30問だけ
            if first < 29 and first + 9 < 29:
                continue
            jobs = [job_for(block, rng) for _ in range(90)]
            cands = []
            for r in P.imap_unordered(make.worker, jobs):
                if not r or r['qa']['answers'] != 1:
                    continue
                # 隠れた池はぜんぶ「両方ダメ」で、「池にもできない」まで考える手は少なめ
                if r.get('hidden') and (r['m']['pond'] < r['hidden'] or r['m']['nopond'] > 2):
                    continue
                k = make.key_of(r)
                if k in seen:
                    continue
                seen.add(k)
                r['level'] = make.level_name(r['m'], len(''.join(r['rows']).replace('#', '').replace('P', '')))
                cands.append(r)
            cands.sort(key=density)
            pick = []
            if n_need == 10:
                for lv, n in want.items():
                    L = [r for r in cands if r['level'] == lv]
                    idx = sorted({round(k * (len(L) - 1) / max(1, n - 1)) for k in range(n)}) if L else []
                    pick += [L[k] for k in idx][:n]
                rest = [r for r in cands if r not in pick]
                pick += rest[len(rest) // 3: len(rest) // 3 + (10 - len(pick))]
            else:
                pick = [cands[len(cands) // 4], cands[len(cands) // 2]]
            # 四角ばかりで見た目に飽きないよう、やさしい変形を早めから混ぜる（試遊の感想 12/11）
            #   第29問：最初の変形（案内つき）、第31〜60問：10問に1問、第61〜100問：10問に2問以上
            if first < 101:
                need = 1 if first < 61 else 2
                have = sum(1 for r in pick if r['shape'] in SHAPES and r['level'] == 'やさしい')
                if need > have:
                    jobs = [(rng2.choice(SHAPES), ('auto',), (0, 2), -1, rng2.randrange(1 << 30), {}) for _ in range(40)]
                    easy = []
                    for r in P.imap_unordered(make.worker, jobs):
                        if not r or r['qa']['answers'] != 1:
                            continue
                        k = make.key_of(r)
                        if k in seen:
                            continue
                        r['level'] = make.level_name(r['m'], len(''.join(r['rows']).replace('#', '').replace('P', '')))
                        if r['level'] == 'やさしい':
                            easy.append((k, r))
                    easy.sort(key=lambda kr: density(kr[1]))
                    pick.sort(key=density)
                    if first < 31:
                        slots = [0]  # 第29問
                    else:
                        slots = [i for i, r in enumerate(pick) if r['level'] == 'やさしい' and r['shape'] not in SHAPES]
                        slots = slots[1:] + slots[:1]  # いちばんやさしい四角は残す
                    for j in slots[:need - have]:
                        if not easy:
                            break
                        k, r = easy.pop(len(easy) // 3 if first >= 31 else 0)
                        seen.add(k)
                        pick[j] = r
            pick.sort(key=density)
            for r in pick:
                q = dict(stage=r['shape'], tut=None, rows=r['rows'], sol=r['sol'], m=r['m'])
                for f in ('hidden', 'marks', 'swap'):
                    if r.get(f):
                        q[f] = r[f]
                q['n'] = max(len(q['rows']), len(q['rows'][0]))
                e = verify.check(q)
                assert not e, (e, q)
                out.append(q)
            print(f'第{first}〜{first + 9}問: 候補{len(cands)} → {len(pick)}問', ' '.join(r['level'][0] for r in pick), flush=True)
    # 最初の変形の盤面に案内をつける
    for q in out:
        if q['stage'] in SHAPES and not q.get('marks') and not q.get('hidden'):
            q['tut'] = 'shape'
            break
    with open(os.path.join(HERE, 'more.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    print(len(out), '問')


if __name__ == '__main__':
    main()
