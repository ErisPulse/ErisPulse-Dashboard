"""自动备份：文件落盘 / 同秒顺延编号 / 保留份数清理 / 文件名校验 / 配置解析 / 失败记录。

备份写坏或清理过头都无法事后补救，这几条路径不依赖 SDK，用桩对象直接验证。
"""

import asyncio
import json
import os
import time
import types

import pytest

import ErisPulse_Dashboard.Core.ApiObservability as ApiObservability
from ErisPulse_Dashboard.Core.ApiObservability import ApiObservabilityMixin

DIR_KEY = "Dashboard.auto_backup_dir"


class _Stub(ApiObservabilityMixin):
    logger = types.SimpleNamespace(info=lambda *a: None, error=lambda *a: None)

    def __init__(self, folder, cfg=None):
        self.folder = str(folder)
        self.cfg = cfg if cfg is not None else {}
        self._auto_backup_last = 0.0
        self._auto_backup_error = ""
        self._auto_backup_wake = None
        self.audit = []
        self.sdk = types.SimpleNamespace(
            config=types.SimpleNamespace(
                getConfig=lambda key: self.folder if key == DIR_KEY else None
            )
        )

    def _load_config(self):
        return self.cfg

    def _add_audit_log(self, action, detail="", request=None):
        self.audit.append((action, detail))

    async def _build_backup(self):
        return {"version": "2.0", "config": {"a": 1}, "storage": {}, "tables": []}


def _freeze_clock(monkeypatch, stamp="20261202-040000"):
    # 按对象打桩：整套测试里有用例会清掉 ErisPulse_Dashboard.Core 属性，点号路径会失效
    monkeypatch.setattr(ApiObservability.time, "strftime", lambda fmt: stamp)


def test_run_writes_json_and_records(tmp_path, monkeypatch):
    _freeze_clock(monkeypatch)
    stub = _Stub(tmp_path / "backups")
    info = asyncio.run(stub.run_auto_backup())
    assert info["ok"], info
    files = sorted(p.name for p in (tmp_path / "backups").iterdir())
    assert files == ["erispulse-backup-20261202-040000.json"], files
    data = json.loads((tmp_path / "backups" / files[0]).read_text(encoding="utf-8"))
    assert data["config"] == {"a": 1}
    assert stub._auto_backup_last > 0 and stub._auto_backup_error == ""
    assert [a for a, _ in stub.audit] == ["auto_backup"]


def test_same_second_runs_are_numbered_not_overwritten(tmp_path, monkeypatch):
    _freeze_clock(monkeypatch)
    stub = _Stub(tmp_path / "backups")
    for _ in range(3):
        assert asyncio.run(stub.run_auto_backup())["ok"]
    names = [f["name"] for f in stub._list_auto_backups()]
    assert len(names) == 3 and len(set(names)) == 3, names
    assert all(n.startswith("erispulse-backup-20261202-040000") for n in names)


def test_prune_keeps_newest_copies(tmp_path, monkeypatch):
    folder = tmp_path / "backups"
    folder.mkdir()
    ages = {"erispulse-backup-oldest.json": 1000, "erispulse-backup-mid.json": 2000, "erispulse-backup-new.json": 3000}
    for name, mtime in ages.items():
        path = folder / name
        path.write_text("{}", encoding="utf-8")
        ts = time.time() - (4000 - mtime)
        os.utime(path, (ts, ts))
    stub = _Stub(folder, cfg={"auto_backup_keep": 2})
    assert stub._prune_auto_backups() == 1
    assert sorted(f["name"] for f in stub._list_auto_backups()) == [
        "erispulse-backup-mid.json",
        "erispulse-backup-new.json",
    ]


@pytest.mark.parametrize(
    "name",
    [
        "",
        "../erispulse-backup-x.json",
        "..\\erispulse-backup-x.json",
        "sub/erispulse-backup-x.json",
        "other-x.json",
        "erispulse-backup-x.txt",
        "erispulse-backup-x.json.part",
    ],
)
def test_rejects_names_outside_backup_dir(tmp_path, name):
    stub = _Stub(tmp_path / "backups")
    assert stub._auto_backup_path(name) is None


def test_accepts_own_backup_name(tmp_path):
    stub = _Stub(tmp_path / "backups")
    path = stub._auto_backup_path("erispulse-backup-20261202-040000.json")
    assert path == tmp_path / "backups" / "erispulse-backup-20261202-040000.json"


def test_config_parsing_and_clamping(tmp_path):
    stub = _Stub(tmp_path, cfg={
        "auto_backup_enabled": "false",
        "auto_backup_interval": "abc",
        "auto_backup_keep": 9999,
    })
    cfg = stub._auto_backup_config()
    assert cfg == {"enabled": False, "interval_hours": 24, "keep": 100}
    assert _Stub(tmp_path)._auto_backup_config() == {
        "enabled": True,
        "interval_hours": 24,
        "keep": 7,
    }
    stub = _Stub(tmp_path, cfg={"auto_backup_enabled": "on", "auto_backup_interval": 0, "auto_backup_keep": 3})
    assert stub._auto_backup_config() == {"enabled": True, "interval_hours": 1, "keep": 3}


def test_failure_is_recorded_not_raised(tmp_path):
    # 备份目录被一个同名文件占住：建目录失败
    blocker = tmp_path / "blocked"
    blocker.write_text("not a dir", encoding="utf-8")
    stub = _Stub(blocker)
    info = asyncio.run(stub.run_auto_backup())
    assert info["ok"] is False and info["error"]
    assert stub._auto_backup_error == info["error"]
    assert asyncio.run(stub._api_backup_auto_run(None)).status_code == 500


def test_state_exposes_files_and_settings(tmp_path, monkeypatch):
    _freeze_clock(monkeypatch)
    stub = _Stub(tmp_path / "backups")
    asyncio.run(stub.run_auto_backup())
    state = stub._auto_backup_state()
    assert state["enabled"] is True and state["keep"] == 7
    assert state["dir"] == str(tmp_path / "backups")
    assert [f["name"] for f in state["files"]] == ["erispulse-backup-20261202-040000.json"]
    assert state["last_backup"]

