"""認証なしで確認できる、3章・5シーンのサンプル作品。既存デモを上書きしない。"""
from pathlib import Path
import sys,json,time
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tests'))
from test_core import RPC
workspace=ROOT/'demo-workspace'
rpc=RPC(workspace)
try:
 projects=rpc.call('workspace.list')
 if projects:
  print(json.dumps({'workspace':str(workspace),'project':projects[0]},ensure_ascii=False));sys.exit(0)
 project=rpc.call('project.create',{'name':'夜明けの図書館'});pid=project['id']
 def add(title,kind='scene',parent='',content=''):
  return rpc.call('node.create',dict(project_id=pid,title=title,kind=kind,parent=parent,content=content))
 character=add('人物設定 · 澪','character',content='# 澪\n\n港町の図書館で働く司書。\n閉館した時計台に届く手紙の差出人を探している。\n\n- 年齢: 二十七歳\n- 願い: 消えた父の最後の一日を知る\n- 苦手: 返事を待つこと\n')
 world=add('世界観 · 港町','world',content='# 港町\n\n東の海に面した町。時計台は十年前の嵐から止まっている。\n古い図書館には、借り手の名前がない本が一冊ある。')
 add('用語 · 返却票','term',content='# 返却票\n\n図書館の本に挟む紙片。日付と印章を照合すること。')
 chapters=[add(title,'chapter') for title in ['第一章　まだ灯る窓','第二章　名前のない本','第三章　夜明けの約束']]
 golden=(ROOT/'fixtures/golden-ja.md').read_text().split('\n',2)[2].replace('novel:character-test','novel:'+character['id'])
 scenes=[add('01 · 時計台からの手紙',parent=chapters[0]['id'],content=golden),add('02 · 閉館後の来客',parent=chapters[0]['id'],content='　閉館のベルが鳴っても、少年は席を立たなかった。\n「この本、返しに来ました」\n\n　澪は返却票を見た。日付は、十年前の今日だった。'),add('03 · 消えた貸出記録',parent=chapters[1]['id'],content='　記録帳の一頁だけが抜けている。\n失くしたのではない。誰かが、切り取ったのだ。\n\n　紙の端に残った青い線は、父の万年筆と同じ色だった。'),add('04 · 海の向こうの時刻',parent=chapters[1]['id'],content='　港の時計は、図書館の時計より五分遅れていた。\n「待っていたのは、手紙じゃなかったんだね」\n\n　少年は、海へ続く階段を指さした。'),add('05 · 最後の返却票',parent=chapters[2]['id'],content='　朝の光が、止まった時計の針を照らした。\n澪は返却票の裏に、初めて自分の名前を書いた。\n\n　「おかえり」\n\n　答えは、もう待たなくてよかった。')]
 add('時系列 · 十年前の嵐','timeline',content='# 十年前の嵐\n\n時計台停止、父の失踪、返却票の日付が一致。第二章で時刻のずれを明らかにする。')
 rpc.call('node.update',dict(project_id=pid,node_id=scenes[0]['id'],status='review',memo='手紙と返却票の時刻を照合する。'))
 rpc.call('settings.set',dict(active_project=pid,panel='explorer',sidebar=True,aiVisible=True,bottom=True,split=True,theme='dark',fontSize=16,tabs=[dict(id=n['id'],project_id=pid) for n in [scenes[0],scenes[1],character]],active=scenes[0]['id'],secondary=scenes[1]['id'],reference=character['id']))
 artifacts={}
 for fmt in ['docx','pdf','md','html','epub']:
  jid=rpc.call('export.submit',dict(project_id=pid,title=project['name'],format=fmt,preset=dict(paper='a4',margin_mm=25,font_size=11,chapter_break=True,cover=True,page_numbers=True,output_name='夜明けの図書館')))['job_id']
  for _ in range(400):
   job=rpc.call('export.status',{'job_id':jid})
   if job['state'] not in ['queued','running']:break
   time.sleep(.05)
  if job['state']!='succeeded':raise RuntimeError(job)
  artifacts[fmt]=job['artifacts'][0]
 (ROOT/'docs/demo.json').write_text(json.dumps({'workspace':str(workspace),'project_id':pid,'artifacts':artifacts},ensure_ascii=False,indent=2)+'\n')
 print(json.dumps(artifacts,ensure_ascii=False,indent=2))
finally:rpc.close()
