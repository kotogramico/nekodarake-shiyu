#!/usr/bin/env python3
"""試遊版の追加問題（第23〜28問）：ハートと稲妻3問 → 隠れた池3問
ジェネレーター（../../ジェネレーター）を使って作り、tools/extra.json に書く。gen.py がこれを後ろにつなげる。
使い方: python3 make_extra.py
"""
import json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.normpath(os.path.join(HERE, '..', '..', 'ジェネレーター'))
sys.path.insert(0, GEN)
from nekogen import core, shapes  # noqa: E402
import verify  # noqa: E402


def board(n, nponds, rng):
    for _ in range(100):
        b, _ = core.board_from_rows(shapes.rect(n, n))
        ps = rng.sample(b.cells, nponds) if nponds else []
        b = core.Board(n, n, ps, ps)
        if not b.shape_problems():
            return b
    raise RuntimeError


def marks_q(n, ease, nponds, rng, tries=60):
    """猫1匹のハートと稲妻。候補の中からいちばんやさしいもの"""
    best = None
    for _ in range(tries):
        b = board(n, rng.choice(nponds), rng)
        r = core.make_marks(b, rng, keep=1, ease=ease)
        if not r:
            continue
        mb, sol, g, m = r
        if mb.count_solutions(g) != 1:
            continue
        C = mb.C
        q = dict(rows=mb.encode(g), sol=mb.encode(sol), m=m,
                 marks=[[a // C, a % C, b2 // C, b2 % C, 'H' if s else 'L'] for a, b2, s in mb.marks])
        if best is None or m['score'] < best['m']['score']:
            best = q
    return best


def hidden_q(n, nh, nponds, rng, want, tries=200):
    """隠れた池。want(m) を満たす候補の中からいちばんやさしいもの"""
    best = None
    for _ in range(tries):
        b = board(n, rng.choice(nponds) + nh, rng)
        keep = rng.randint(0, int(len(b.cells) * 0.7))
        r = core.make_hidden(b, nh, rng, keep=keep)
        if not r or r[3]['pond'] < nh or not want(r[3]):  # 池はぜんぶ「両方ダメ」で見つかる
            continue
        hb, sol, g, m = r
        if hb.count_solutions(g) != 1:
            continue
        q = dict(rows=hb.encode(g), sol=hb.encode(sol), m=m, hidden=nh)
        # 「池にもできない」まで考える手が少ないものを優先
        key = (m['nopond'], m['score'])
        if best is None or key < best[0]:
            best = (key, q)
    return best[1] if best else None


def main():
    rng = random.Random(2312)
    out = []
    # ハートと稲妻：1問目は印多め（やさしく）、だんだん印を減らす
    out.append(dict(stage='ハート稲妻', tut='marks', **marks_q(4, 0.6, [0], rng)))
    out.append(dict(stage='ハート稲妻', tut=None, **marks_q(5, 0.4, [1, 2], rng)))
    out.append(dict(stage='ハート稲妻', tut=None, **marks_q(5, 0.2, [1, 2], rng)))
    # 隠れた池：1問目は「白も黒も置けない」がはっきりした、ごくやさしい問題（最初の一手が池）
    out.append(dict(stage='隠れた池', tut='hidden', **hidden_q(4, 1, [1], rng, lambda m: m['first'] == 'pond' and m['bocchi'] == 0)))
    out.append(dict(stage='隠れた池', tut=None, **hidden_q(5, 1, [1, 2], rng, lambda m: m['bocchi'] <= 1 and m['steps'] >= 8, tries=400)))
    out.append(dict(stage='隠れた池', tut=None, **hidden_q(5, 2, [1], rng, lambda m: m['bocchi'] <= 1 and m['steps'] >= 8, tries=600)))
    out[1:3] = sorted(out[1:3], key=lambda q: q['m']['score'])  # 案内のあとの2問は、やさしい順
    out[4:6] = sorted(out[4:6], key=lambda q: q['m']['score'])
    for q in out:
        q['n'] = max(len(q['rows']), len(q['rows'][0]))
        e = verify.check(q)
        assert not e, e
        print(q['stage'], q['m']['score'], len(q.get('marks', [])), q.get('hidden'), q['m'].get('pond'), q['m'].get('pondcount'), q['m'].get('nopond'), ' '.join(q['rows']))
    with open(os.path.join(HERE, 'extra.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)


if __name__ == '__main__':
    main()
