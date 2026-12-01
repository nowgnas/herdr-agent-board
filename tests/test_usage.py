"""board-usage/usage.py 캐시·증분 집계 테스트.

실제 사용자 기록은 읽지 않습니다. 임시 HOME에 합성 Claude/Codex JSONL을 만들고,
캐시 디렉터리도 임시 경로(HERDR_AGENT_BOARD_CACHE)로 지정합니다.
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / 'mods' / 'board-usage' / 'usage.py'
LEGACY = REPO / 'tests' / 'fixtures' / 'usage_legacy.py'


def load_usage():
    spec = importlib.util.spec_from_file_location('board_usage', SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def jl(*events):
    return ''.join(json.dumps(e, ensure_ascii=False) + '\n' for e in events)


def month_start(ts):
    t = time.localtime(ts)
    return time.mktime((t.tm_year, t.tm_mon, 1, 0, 0, 0, 0, 0, -1))


def next_month(ts, day=3):
    t = time.localtime(ts)
    y, m = (t.tm_year + 1, 1) if t.tm_mon == 12 else (t.tm_year, t.tm_mon + 1)
    return time.mktime((y, m, day, 12, 0, 0, 0, 0, -1))


class Fixture:
    def __init__(self, base):
        self.base = Path(base)
        self.home = self.base / 'home'
        self.cache = self.base / 'cache'
        self.proj = self.base / 'work' / 'proj'
        self.sub = self.proj / 'sub'
        self.other = self.base / 'work' / 'other'
        for d in (self.sub, self.other):
            d.mkdir(parents=True)
        self.claude = self.home / '.claude' / 'projects'
        self.codex = self.home / '.codex' / 'sessions' / '2026' / '11'
        self.files = {}

    def write(self, rel, text, mtime=None):
        path = self.home / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        if mtime is not None:
            os.utime(path, (mtime, mtime))
        self.files[rel] = path
        return path

    def populate(self, mtime=None):
        proj, sub, other = str(self.proj), str(self.sub), str(self.other)
        usage = {'input_tokens': 100000, 'output_tokens': 200000, 'cache_read_input_tokens': 30000, 'cache_creation_input_tokens': 4000}
        # 프로젝트 세션: 스킬 2회(중복 id 1회), forge Bash, mcp forge, 단가표 모델
        self.write('.claude/projects/p1/a.jsonl', jl(
            {'type': 'user', 'cwd': sub, 'message': {'role': 'user', 'content': '안녕 "cwd": "/fake"'}},
            {'type': 'assistant', 'cwd': sub, 'message': {'model': 'claude-opus-5-5', 'usage': usage, 'content': [
                {'type': 'tool_use', 'id': 't1', 'name': 'Skill', 'input': {'skill': 'review:pr'}},
                {'type': 'tool_use', 'id': 't1', 'name': 'Skill', 'input': {'skill': 'review:pr'}},
                {'type': 'tool_use', 'id': 't2', 'name': 'Bash', 'input': {'command': 'forge task list', 'cwd': other}},
            ]}},
            {'type': 'assistant', 'cwd': sub, 'message': {'model': 'claude-unknown', 'usage': usage, 'content': [
                {'type': 'tool_use', 'id': 't3', 'name': 'mcp__forge__card', 'input': {}},
                {'type': 'tool_use', 'id': 't4', 'name': 'Skill', 'input': {'skill': 'deploy'}},
            ]}},
            {'type': 'system', 'cwd': sub},
        ) + 'not json\n', mtime)
        # 다른 경로에서 시작해 중간에 프로젝트로 이동(usage·tool_use 없는 줄의 cwd도 반영돼야 함)
        self.write('.claude/projects/p2/b.jsonl', jl(
            {'type': 'user', 'cwd': other, 'message': {'content': 'x'}},
            {'type': 'assistant', 'cwd': other, 'message': {'model': 'claude-sonnet-5-5', 'usage': usage, 'content': []}},
            {'type': 'user', 'cwd': proj},
        ), mtime)
        # 프로젝트 밖 세션
        self.write('.claude/projects/p3/c.jsonl', jl(
            {'type': 'assistant', 'cwd': other, 'message': {'model': 'claude-haiku-5-5', 'usage': usage, 'content': [
                {'type': 'tool_use', 'id': 'x', 'name': 'Skill', 'input': {'skill': 'other-skill'}}]}},
            # usage·tool_use 없는 줄의 중첩 cwd는 프로젝트 판정에 쓰이면 안 됨(사전 필터 검증)
            {'type': 'progress', 'cwd': other, 'data': {'cwd': proj}},
            {'type': 'progress', 'data': {'cwd': proj}},
        ), mtime)
        # Codex: 프로젝트 세션과 밖 세션
        cu = {'input_tokens': 5000, 'cached_input_tokens': 1000, 'output_tokens': 700}
        self.write('.codex/sessions/2026/11/s1.jsonl', jl(
            {'type': 'session_meta', 'payload': {'cwd': proj}},
            {'type': 'token_usage_record', 'payload': {'usage': cu}},
            {'type': 'response_item', 'payload': {'type': 'custom_tool_call', 'name': 'exec', 'input': 'cat ~/.codex/skills/tdd/SKILL.md'}},
            {'type': 'response_item', 'payload': {'type': 'custom_tool_call', 'name': 'exec', 'input': 'forge verify'}},
        ), mtime)
        self.write('.codex/sessions/2026/11/s2.jsonl', jl(
            {'type': 'session_meta', 'payload': {'cwd': other}},
            {'type': 'token_usage_record', 'payload': {'usage': cu}},
        ), mtime)

    def env(self):
        env = dict(os.environ)
        env['HOME'] = str(self.home)
        env['HERDR_AGENT_BOARD_CACHE'] = str(self.cache)
        env.pop('XDG_CACHE_HOME', None)
        return env


def strip(result):
    out = dict(result)
    out.pop('_cache', None)
    out['codex'] = {k: v for k, v in result['codex'].items() if k != '_cache'}
    return json.loads(json.dumps(out))


class UsageCacheTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.fx = Fixture(self.tmp.name)
        self.fx.populate()
        # 모듈을 불러오기 전에 HOME을 임시 경로로 바꿔, 실제 사용자 기록을 절대 읽지 않게 합니다.
        self.patch_home = mock.patch.dict(os.environ, self.fx.env(), clear=True)
        self.patch_home.start()
        self.addCleanup(self.patch_home.stop)
        self.assertEqual(Path.home(), self.fx.home)
        self.usage = load_usage()

    def tearDown(self):
        self.tmp.cleanup()

    def collect(self, root=None, now=None):
        return self.usage.collect(str(root or self.fx.proj), home=self.fx.home, cache_dir=self.fx.cache, now=now)

    def legacy(self, root):
        out = subprocess.run([sys.executable, '-I', str(LEGACY), str(root)], env=self.fx.env(), capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_결과가_기존_구현과_같다_캐시_전후_모두(self):
        for root in (self.fx.proj, self.fx.other, self.fx.sub):
            with self.subTest(root=str(root)):
                expected = self.legacy(root)
                self.assertEqual(strip(self.collect(root)), expected)  # 첫 실행(캐시 생성 또는 재사용)
                self.assertEqual(strip(self.collect(root)), expected)  # 캐시 재사용
        first = strip(self.collect())
        self.assertEqual(first['sessions'], 2)
        self.assertEqual(first['skill_sessions'], 1)
        self.assertEqual(first['forge_sessions'], 1)
        self.assertEqual(first['codex']['sessions'], 1)
        self.assertGreater(first['account_cost_usd'], first['cost_usd'])

    def test_두번째_실행은_파일을_다시_파싱하지_않는다(self):
        first = self.collect()
        self.assertEqual(first['_cache']['parsed'], 5)
        with mock.patch.object(self.usage, 'parse_claude_file', side_effect=AssertionError('재파싱')), \
             mock.patch.object(self.usage, 'parse_codex_file', side_effect=AssertionError('재파싱')):
            second = self.collect()
        self.assertEqual(second['_cache']['parsed'], 0)
        self.assertEqual(second['_cache']['reused'], 5)
        self.assertEqual(strip(first), strip(second))

    def test_한_파일만_바뀌면_그_파일만_다시_읽는다(self):
        self.collect()
        path = self.fx.files['.claude/projects/p3/c.jsonl']
        with open(path, 'a', encoding='utf-8') as f:
            f.write(json.dumps({'type': 'user', 'cwd': str(self.fx.proj)}) + '\n')
        st = path.stat()
        os.utime(path, (st.st_atime, st.st_mtime + 5))
        calls = []
        real = self.usage.parse_claude_file
        with mock.patch.object(self.usage, 'parse_claude_file', side_effect=lambda f, *a: calls.append(f) or real(f, *a)):
            result = self.collect()
        self.assertEqual([Path(c).name for c in calls], ['c.jsonl'])
        self.assertEqual(result['_cache']['parsed'], 1)
        self.assertEqual(strip(result), self.legacy(self.fx.proj))
        self.assertEqual(result['sessions'], 3)  # c.jsonl이 이제 프로젝트 세션

    def test_다른_cwd에서도_계정_비용을_재사용한다(self):
        a = self.collect(self.fx.proj)
        with mock.patch.object(self.usage, 'parse_claude_file', side_effect=AssertionError('재파싱')), \
             mock.patch.object(self.usage, 'parse_codex_file', side_effect=AssertionError('재파싱')):
            b = self.collect(self.fx.other)
        self.assertEqual(b['account_cost_usd'], a['account_cost_usd'])
        self.assertEqual(b['codex']['account_cost_usd'], a['codex']['account_cost_usd'])
        self.assertNotEqual(b['cost_usd'], a['cost_usd'])
        self.assertEqual(strip(b), self.legacy(self.fx.other))

    def test_새_달이면_캐시를_무효화한다(self):
        # 파일 mtime을 다음 달 2일로 두면, 이번 달과 다음 달 모두 집계 대상
        later = next_month(time.time(), day=2)
        for path in self.fx.files.values():
            os.utime(path, (later, later))
        self.collect(now=time.time())
        cache_file = self.fx.cache / self.usage.CACHE_NAME
        month_before = json.loads(cache_file.read_text())['month']
        result = self.collect(now=next_month(time.time(), day=3))
        self.assertEqual(result['_cache']['parsed'], 5)
        self.assertNotEqual(json.loads(cache_file.read_text())['month'], month_before)

    def test_지난_달_파일은_빠지고_캐시에서도_지워진다(self):
        old = month_start(time.time()) - 86400
        path = self.fx.files['.codex/sessions/2026/11/s2.jsonl']
        os.utime(path, (old, old))
        result = self.collect()
        self.assertEqual(result['_cache']['parsed'], 4)
        self.assertEqual(strip(result), self.legacy(self.fx.proj))
        data = json.loads((self.fx.cache / self.usage.CACHE_NAME).read_text())
        self.assertEqual(len(data['files']), 4)

    def test_캐시에는_세션_본문이나_경로를_평문으로_두지_않는다(self):
        self.collect()
        text = (self.fx.cache / self.usage.CACHE_NAME).read_text()
        for secret in (str(self.fx.proj), str(self.fx.other), str(self.fx.home), 'forge task', '안녕', 'a.jsonl'):
            self.assertNotIn(secret, text)
        self.assertIn('review:pr', text)  # 스킬 이름 집계만 남음

    def test_스크립트_실행은_기존_JSON_형식을_출력한다(self):
        out = subprocess.run([sys.executable, '-I', str(SCRIPT), str(self.fx.proj)], env=self.fx.env(), capture_output=True, text=True, check=True)
        data = json.loads(out.stdout)
        self.assertEqual(strip(data), self.legacy(self.fx.proj))
        self.assertTrue((self.fx.cache / self.usage.CACHE_NAME).exists())

    def test_캐시가_깨져_있어도_다시_만든다(self):
        self.fx.cache.mkdir(parents=True)
        (self.fx.cache / self.usage.CACHE_NAME).write_text('{broken')
        self.assertEqual(strip(self.collect()), self.legacy(self.fx.proj))

    def test_필드가_빠지거나_타입이_틀린_캐시_항목만_다시_파싱한다(self):
        expected = strip(self.collect())
        cache_file = self.fx.cache / self.usage.CACHE_NAME
        data = json.loads(cache_file.read_text())
        keys = sorted(data['files'])
        self.assertEqual(len(keys), 5)
        del data['files'][keys[0]]['cost']              # 리뷰 재현: cost 없는 레코드
        data['files'][keys[1]]['places'] = 'nope'       # 타입 오류
        data['files'][keys[2]] = ['not', 'a', 'dict']   # 레코드 자체가 dict 아님
        cache_file.write_text(json.dumps(data))
        for _ in range(2):  # 연속 실행 모두 KeyError 없이 같은 결과, 두 번째는 고쳐진 캐시 재사용
            result = self.collect()
            self.assertEqual(strip(result), expected)
        self.assertEqual(result['_cache'], {'parsed': 0, 'reused': 5})

    def test_잘못된_항목만_재파싱_횟수(self):
        self.collect()
        cache_file = self.fx.cache / self.usage.CACHE_NAME
        data = json.loads(cache_file.read_text())
        key = sorted(data['files'])[0]
        del data['files'][key]['cost']
        cache_file.write_text(json.dumps(data))
        self.assertEqual(self.collect()['_cache'], {'parsed': 1, 'reused': 4})

    def test_같은_assistant_message가_여러_줄에_반복돼도_비용은_한_번만(self):
        # 실제 세션 로그는 한 assistant 메시지(하나의 id)가 content block 수만큼 여러 줄에
        # usage를 그대로 들고 반복돼 나타난다(관찰: 같은 id가 평균 2회 가까이 반복, 계정 전체
        # 비용이 약 2배로 부풀려짐). id가 같으면 한 번만 더해야 한다.
        usage = {'input_tokens': 1000, 'output_tokens': 2000, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 0}
        repeated = {'type': 'assistant', 'cwd': str(self.fx.sub), 'message': {
            'id': 'msg_dup', 'model': 'claude-sonnet-5-5', 'usage': usage, 'content': [
                {'type': 'tool_use', 'id': 'd1', 'name': 'Bash', 'input': {'command': 'echo hi'}}]}}
        path = self.fx.write('.claude/projects/pdup/d.jsonl', jl(repeated, repeated, repeated))
        once = self.usage.claude_cost(usage, 'claude-sonnet-5-5')
        record = self.usage.parse_claude_file(str(path))
        self.assertAlmostEqual(record['cost'], once)  # 3번 반복돼도 1번 치만

    def test_message_id가_없으면_안전하게_그대로_더한다(self):
        # id 없는 합성 메시지(기존 테스트 fixture들)는 지금까지와 동일하게 매번 더해집니다 —
        # dedup은 id가 있을 때만 걸리는 안전한 보강이라, id 없는 호출부는 영향받지 않습니다.
        usage = {'input_tokens': 1000, 'output_tokens': 2000, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 0}
        no_id = {'type': 'assistant', 'cwd': str(self.fx.sub), 'message': {'model': 'claude-sonnet-5-5', 'usage': usage, 'content': []}}
        path = self.fx.write('.claude/projects/pnoid/e.jsonl', jl(no_id, no_id))
        once = self.usage.claude_cost(usage, 'claude-sonnet-5-5')
        record = self.usage.parse_claude_file(str(path))
        self.assertAlmostEqual(record['cost'], once * 2)

    def test_파일_mtime은_이번_달이어도_지난달_줄은_비용에서_뺀다(self):
        # 세션 파일 하나가 지난달에 시작해 이번 달까지 이어지면(흔한 경우), 파일의 mtime은
        # "이번 달"이라 스캔 대상에 들지만, 그 안에는 지난달에 쓴 줄도 섞여 있다. 줄마다
        # timestamp로 실제 이번 달 몫만 집계해야 한다(파일 전체를 통째로 더하면 안 됨).
        now = time.time()
        t = time.localtime(now)
        cutoff = month_start(now)
        last_y, last_m = (t.tm_year - 1, 12) if t.tm_mon == 1 else (t.tm_year, t.tm_mon - 1)
        last_month_ts = f'{last_y:04d}-{last_m:02d}-15T00:00:00.000Z'
        this_month_ts = f'{t.tm_year:04d}-{t.tm_mon:02d}-02T00:00:00.000Z'
        usage = {'input_tokens': 1000, 'output_tokens': 2000, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 0}
        old = {'type': 'assistant', 'timestamp': last_month_ts, 'cwd': str(self.fx.sub),
               'message': {'id': 'msg_old', 'model': 'claude-sonnet-5-5', 'usage': usage, 'content': []}}
        new = {'type': 'assistant', 'timestamp': this_month_ts, 'cwd': str(self.fx.sub),
               'message': {'id': 'msg_new', 'model': 'claude-sonnet-5-5', 'usage': usage, 'content': []}}
        path = self.fx.write('.claude/projects/pmonth/f.jsonl', jl(old, new))
        once = self.usage.claude_cost(usage, 'claude-sonnet-5-5')
        record = self.usage.parse_claude_file(str(path), cutoff=cutoff)
        self.assertAlmostEqual(record['cost'], once)  # 지난달 줄은 빠지고 이번 달 줄 1개 치만

    def test_codex도_파일_mtime만으로_지난달_record를_같이_더하지_않는다(self):
        now = time.time()
        t = time.localtime(now)
        cutoff = month_start(now)
        last_y, last_m = (t.tm_year - 1, 12) if t.tm_mon == 1 else (t.tm_year, t.tm_mon - 1)
        last_month_ts = f'{last_y:04d}-{last_m:02d}-15T00:00:00.000Z'
        this_month_ts = f'{t.tm_year:04d}-{t.tm_mon:02d}-02T00:00:00.000Z'
        cu = {'input_tokens': 5000, 'cached_input_tokens': 1000, 'output_tokens': 700}
        path = self.fx.write('.codex/sessions/2026/11/month.jsonl', jl(
            {'type': 'session_meta', 'payload': {'cwd': str(self.fx.sub)}},
            {'type': 'token_usage_record', 'timestamp': last_month_ts, 'payload': {'usage': cu}},
            {'type': 'token_usage_record', 'timestamp': this_month_ts, 'payload': {'usage': cu}},
        ))
        once = self.usage.codex_cost(cu)
        record = self.usage.parse_codex_file(str(path), cutoff=cutoff)
        self.assertAlmostEqual(record['cost'], once)

    def test_valid_record(self):
        ok = {'cost': 0, 'skill': False, 'forge': True, 'skills': {'a': 2}, 'places': ['h'], 'mtime': 1, 'size': 2}
        self.assertTrue(self.usage.valid_record(ok))
        self.assertTrue(self.usage.valid_record(dict(ok, cost=1.5)))
        for bad in ({k: v for k, v in ok.items() if k != 'cost'}, dict(ok, cost='1'), dict(ok, cost=True),
                    dict(ok, skill=1), dict(ok, skills={'a': 'x'}), dict(ok, skills=[]), dict(ok, places=[1]),
                    dict(ok, mtime=None), dict(ok, size=1.0), None, [], 'x'):
            with self.subTest(bad=bad):
                self.assertFalse(self.usage.valid_record(bad))


if __name__ == '__main__':
    unittest.main()
