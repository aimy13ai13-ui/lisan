#!/usr/bin/env python3
"""Regenerate window.COURSE_SEEDS + window.COURSE_SEED_STAMP inside index.html.

Fails (exit 1) instead of shipping when the content file drifts from what this
build understands: unknown schema_version, or counts that do not match the
seed we just built.  Usage:
    python3 build-seed.py CONTENT.json SOURCE.html [DEPLOY.html]
"""
import json, sys, hashlib, re, os

# المستويات اللي بتتحزم في الصفحة. إضافة مستوى = سطر هنا (أو --levels على الأمر).
BUNDLED_LEVELS = ['a0-1', 'k1-1']
LEVELS = []
SUPPORTED_SCHEMA = '1.0'
STAMP_KEYS = ['levels', 'stages', 'conversations', 'lessons', 'steps', 'items', 'exams', 'exam_sections', 'glosses']

def die(msg):
    sys.stderr.write('BUILD REFUSED: ' + msg + '\n')
    sys.exit(1)

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    levels_flag = []
    for a in sys.argv[1:]:
        if a.startswith('--levels='):
            levels_flag = [x.strip() for x in a.split('=', 1)[1].split(',') if x.strip()]
    if len(args) < 2:
        die('usage: build-seed.py CONTENT.json SOURCE.html [DEPLOY.html] [--levels=a0-1,k1-1]')
    content_path = args[0]
    src_path = args[1]
    out_path = args[2] if len(args) > 2 else None
    raw = open(content_path, 'rb').read()
    sha = hashlib.sha256(raw).hexdigest()
    d = json.loads(raw.decode('utf-8'))

    if str(d.get('schema_version')) != SUPPORTED_SCHEMA:
        die('content schema_version=%r, this build only understands %r' % (d.get('schema_version'), SUPPORTED_SCHEMA))

    # المستويات: كل اللي في الملف، أو اللي يتحدد بالفلاج
    all_levels = [l['id'] for l in d['levels']]
    global LEVELS
    LEVELS = list(levels_flag) if levels_flag else [x for x in BUNDLED_LEVELS if x in all_levels]
    unknown = [x for x in LEVELS if x not in all_levels]
    if unknown:
        die('requested levels not in the content file: %s' % ', '.join(unknown))

    # ===== بوابات الجودة: أي مستوى ناقص يوقف البناء =====
    problems = []
    for lid in LEVELS:
        stages = [s for s in d['stages'] if s.get('level_id') == lid]
        lessons = [l for l in d['lessons'] if l.get('level_id') == lid]
        exams = [e for e in d['exams'] if e.get('level_id') == lid]
        if not stages:
            problems.append('%s: no stages' % lid)
        if not lessons:
            problems.append('%s: no lessons' % lid)
        for st in stages:
            st_lessons = [l for l in lessons if l.get('stage_id') == st['id']]
            if not st_lessons:
                problems.append('%s stage %s: no lessons' % (lid, st['id']))
            st_exams = [e for e in exams if e.get('stage_id') == st['id'] and (e.get('kind') == 'stage')]
            if not st_exams:
                problems.append('%s stage %s: no stage exam' % (lid, st['id']))
        if not [e for e in exams if e.get('kind') == 'level']:
            problems.append('%s: no level exam' % lid)
        for e in exams:
            secs = [s for s in d['exam_sections'] if s.get('exam_id') == e['id']]
            if not secs:
                problems.append('%s exam %s: no sections' % (lid, e['id']))
            if any((s.get('points') or 0) <= 0 for s in secs):
                problems.append('%s exam %s: a section has no points' % (lid, e['id']))
        lids = {l['id'] for l in lessons}
        for l in lessons:
            if not [s for s in d['steps'] if s.get('lesson_id') == l['id']]:
                problems.append('%s lesson %s: no steps' % (lid, l['id']))
    if problems:
        die('content is not shippable:\n  - ' + '\n  - '.join(problems))
    for k in ('levels', 'stages', 'conversations', 'lessons', 'steps', 'items', 'exams', 'exam_sections', 'glosses'):
        if k not in d:
            die('content file is missing the %r collection' % k)

    out, counts = {}, {}
    for lid in LEVELS:
        lvl = [l for l in d['levels'] if l.get('id') == lid]
        if not lvl:
            die('level %r is not in the content file' % lid)
        stages = [s for s in d['stages'] if s.get('level_id') == lid]
        convs = [c for c in d['conversations'] if c.get('level_id') == lid]
        lessons = [dict(l) for l in d['lessons'] if l.get('level_id') == lid]
        lids = {l['id'] for l in lessons}
        steps = [s for s in d['steps'] if s.get('lesson_id') in lids]
        sids = {s['id'] for s in steps}
        items = [i for i in d['items'] if i.get('step_id') in sids]
        exams = [dict(e) for e in d['exams'] if e.get('level_id') == lid]
        eids = {e['id'] for e in exams}
        secs = [s for s in d['exam_sections'] if s.get('exam_id') in eids]
        glosses = [g for g in d['glosses'] if g.get('level_id') in (lid, None)]
        by_step, by_les = {}, {}
        for i in items:
            by_step.setdefault(i['step_id'], []).append(i)
        for s in steps:
            s = dict(s); s['items'] = by_step.get(s['id'], [])
            by_les.setdefault(s['lesson_id'], []).append(s)
        for l in lessons:
            l['steps'] = by_les.get(l['id'], [])
        for e in exams:
            e['sections'] = [s for s in secs if s.get('exam_id') == e['id']]
        out[lid] = {'level': lvl[0], 'stages': stages, 'conversations': convs,
                    'lessons': lessons, 'exams': exams, 'glosses': glosses}
        counts[lid] = {'stages': len(stages), 'conversations': len(convs), 'lessons': len(lessons),
                       'steps': len(steps), 'items': len(items), 'exams': len(exams),
                       'exam_sections': len(secs), 'glosses': len(glosses)}

    # self-check: the seed we are about to embed must match the stamp we embed with it
    for lid, c in counts.items():
        s = out[lid]
        got = {'stages': len(s['stages']), 'conversations': len(s['conversations']),
               'lessons': len(s['lessons']),
               'steps': sum(len(l['steps']) for l in s['lessons']),
               'items': sum(len(st['items']) for l in s['lessons'] for st in l['steps']),
               'exams': len(s['exams']),
               'exam_sections': sum(len(e['sections']) for e in s['exams']),
               'glosses': len(s['glosses'])}
        for k in got:
            if got[k] != c[k]:
                die('seed/stamp mismatch on %s.%s: seed %d, stamp %d' % (lid, k, got[k], c[k]))

    stamp = {'content_file': os.path.basename(content_path), 'content_sha256': sha,
             'schema_version': SUPPORTED_SCHEMA, 'levels': LEVELS, 'counts': counts,
             'generated_at': __import__('datetime').datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ')}

    seed_js = 'window.COURSE_SEED_STAMP = ' + json.dumps(stamp, ensure_ascii=False, separators=(',', ':')) + ';\n'
    seed_js += 'window.COURSE_SEEDS = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'

    src = open(src_path, encoding='utf-8').read()
    pat = re.compile(r'window\.COURSE_SEED_STAMP = .*?;\nwindow\.COURSE_SEEDS = .*?;\n', re.S)
    if pat.search(src):
        src = pat.sub(lambda m: seed_js, src, count=1)
    else:
        pat2 = re.compile(r'window\.COURSE_SEEDS = .*?;\n', re.S)
        if not pat2.search(src):
            die('no window.COURSE_SEEDS line found in %s' % src_path)
        src = pat2.sub(lambda m: seed_js, src, count=1)
    open(src_path, 'w', encoding='utf-8').write(src)

    if out_path:
        dep = src.replace('SUPABASE_URL: "",', 'SUPABASE_URL: "https://muuvevlezkeyvddihula.supabase.co",')
        dep = dep.replace('SUPABASE_ANON_KEY: "",', 'SUPABASE_ANON_KEY: "sb_publishable_8WMTdp5HBnbrwrFIIa9Ueg_otSqB46M",')
        if 'muuvevlezkeyvddihula.supabase.co' not in dep:
            die('deploy copy has no Supabase URL after config restore')
        open(out_path, 'w', encoding='utf-8').write(dep)

    print('OK sha256=%s' % sha)
    print('bytes seed=%d source=%d deploy=%s' % (len(seed_js.encode()), len(src.encode()),
          len(open(out_path, encoding='utf-8').read().encode()) if out_path else '-'))
    for lid, c in counts.items():
        print(lid, c)

main()
