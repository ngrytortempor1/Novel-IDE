"""Exercise NSIS in an isolated Wine prefix or a fresh native Windows test account."""
import hashlib, json, os, pathlib, subprocess, tempfile, time
ROOT = pathlib.Path(__file__).resolve().parents[1]
WINE = os.environ.get('NOVEL_INSTALLER_TEST_WINE')
if WINE:
    PREFIX = pathlib.Path(os.environ['WINEPREFIX'])
    assert PREFIX.name.startswith('wine-prefix-installer'), 'Use an isolated installer test prefix'
else:
    assert os.name == 'nt', 'Windows or an isolated Wine prefix is required'
    import winreg
    for hive in [winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE]:
        try: root=winreg.OpenKey(hive, r'Software\Microsoft\Windows\CurrentVersion\Uninstall')
        except FileNotFoundError: continue
        with root:
            for i in range(winreg.QueryInfoKey(root)[0]):
                with winreg.OpenKey(root, winreg.EnumKey(root, i)) as key:
                    try: name=winreg.QueryValueEx(key,'DisplayName')[0]
                    except FileNotFoundError: continue
                    assert name != 'Novel IDE', 'Use a fresh Windows test account with no installed Novel IDE'
def argv(*args):return ([WINE] if WINE else [])+list(map(str,args))
VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf8'))['version']
INSTALLER = ROOT / f'release/Novel-IDE-{VERSION}-windows-x64-Setup.exe'
STAGE = ROOT / 'release/win-unpacked'
HELPER = ROOT / 'target/windows-installer-ui.exe'
def wire(p): return 'Z:' + str(pathlib.Path(p).resolve()).replace('/', '\\') if WINE else str(pathlib.Path(p).resolve())
def run(*args, timeout=90):
    return subprocess.run(argv(*args), capture_output=True, encoding='utf8', errors='replace', timeout=timeout)
def ui(action,*args): return run(wire(HELPER),action,*args,timeout=15)
def wait(check,seconds=90):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        result=check()
        if result: return result
        time.sleep(.25)
    raise AssertionError('Timed out waiting for installer state')
def sha(p):
    h=hashlib.sha256()
    with pathlib.Path(p).open('rb') as f:
        while block:=f.read(1024*1024):h.update(block)
    return h.hexdigest()
report={'date':'2026-10-10','environment':'isolated Wine prefix / Xvfb' if WINE else 'native Windows test account','native_windows_11':'unverified' if WINE else 'see test account OS version','checks':{}}
with tempfile.TemporaryDirectory(prefix='novel-installer-') as temporary:
    install=pathlib.Path(temporary)/'日本語 空白'/'Novel IDE'
    install.parent.mkdir()
    process=subprocess.Popen(argv(str(INSTALLER),'/currentuser','/D='+wire(install)),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    pages=[]
    def advance():
        state=ui('list')
        if state.returncode: return False
        if 'README（使い方）を開く' in state.stdout: return state.stdout
        if ui('next').returncode==0:pages.append(state.stdout)
        return False
    finish=wait(advance,180)
    readme=next(line for line in finish.splitlines() if 'README（使い方）を開く' in line)
    assert readme.split('\t')[2]=='1',finish
    assert any('Button' in line and 'Novel IDE' in line and line.split('\t')[2]=='0' for line in finish.splitlines()),finish
    report['checks']['japanese_wizard_and_finish_options']=True
    report['wizard_pages']=len(pages)
    assert ui('next').returncode==0
    process.wait(timeout=20)
    assert process.returncode==0
    text=wait(lambda: (r.stdout if (r:=ui('readme')).returncode==0 else False))
    assert 'スニペット' in text and 'README-ja.txt' in text,text
    assert ui('close-readme').returncode==0
    report['checks']['finish_opens_japanese_readme']=True
    links=list((PREFIX/'drive_c/users').glob('*/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Novel IDE/README-ja.lnk')) if WINE else [pathlib.Path(os.environ['APPDATA'])/'Microsoft/Windows/Start Menu/Programs/Novel IDE/README-ja.lnk']
    assert len(links)==1,links
    assert (links[0].parent/'Novel IDE.lnk').is_file()
    assert ui('open',wire(links[0])).returncode==0
    wait(lambda: (r.stdout if (r:=ui('readme')).returncode==0 and 'スニペット' in r.stdout else False))
    assert ui('close-readme').returncode==0
    report['checks']['start_menu_readme_shortcut']=True
    expected={p.relative_to(STAGE).as_posix():sha(p) for p in STAGE.rglob('*') if p.is_file()}
    assert all((install/p).is_file() and sha(install/p)==h for p,h in expected.items())
    report['installed_stage_files_verified']=len(expected)
    report['checks']['unicode_space_path_and_all_payload_files']=True
    guide=(install/'README-ja.txt').read_bytes()
    assert guide.startswith(b'\xef\xbb\xbf') and b'\r\n' in guide
    profile=links[0].parents[7]
    # Outside the application install directory, like the real default workspace.
    manuscript=profile/'Documents/Novel IDE Workspace'/(pathlib.Path(temporary).name+'.md')
    settings=profile/'AppData/Roaming/novel-ide'/(pathlib.Path(temporary).name+'.json')
    for p in [manuscript,settings]:p.parent.mkdir(parents=True,exist_ok=True);p.write_text('保持する日本語の入力',encoding='utf8')
    original={p:sha(p) for p in [manuscript,settings]}
    workspace=pathlib.Path(temporary)/'作品'
    env={**os.environ,'NOVEL_RPC_TOKEN':'installer-test'}
    request={'id':'test','api_version':'1.0','actor':'ui','token':'installer-test','method':'project.create','params':{'name':'インストール後の作品'}}
    core=subprocess.run(argv(str(install/'resources/bin/novel-core.exe'),wire(workspace),wire(install/'resources/tools')),input=json.dumps(request,ensure_ascii=False)+'\n',capture_output=True,text=True,encoding='utf8',env=env,timeout=30)
    result=json.loads(core.stdout.splitlines()[0]);assert result['result']['name']=='インストール後の作品',result
    report['checks']['installed_core_creates_project']=True
    assert run(str(INSTALLER),'/S','/currentuser','/D='+wire(install),timeout=180).returncode==0
    assert all((install/p).is_file() and sha(install/p)==h for p,h in expected.items())
    assert all(sha(p)==h for p,h in original.items())
    report['checks']['silent_reinstall_and_data_preservation']=True
    uninstall=install/'Uninstall Novel IDE.exe'
    assert uninstall.is_file()
    assert run(str(uninstall),'/S','/currentuser').returncode==0
    wait(lambda:not install.exists())
    assert not links[0].exists() and not (links[0].parent/'Novel IDE.lnk').exists()
    assert all(sha(p)==h for p,h in original.items())
    report['checks']['uninstall_removes_app_and_shortcuts_preserves_data']=True
    for p in original:p.unlink()
report['passed']=all(report['checks'].values())
report['installer_sha256']=sha(INSTALLER)
report['installer_bytes']=INSTALLER.stat().st_size
pathlib.Path(os.environ.get('NOVEL_INSTALLER_REPORT',str(ROOT/'docs/checks-installer.json'))).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))
