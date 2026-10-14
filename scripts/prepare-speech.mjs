import fs from "node:fs";
import path from "node:path";
import {spawnSync}from "node:child_process";
export function prepareSpeech(){
 if(process.platform!=="win32")return;
 const output=path.resolve("resources/platforms/win32-x64/runtime/novel-speech.exe");
 fs.mkdirSync(path.dirname(output),{recursive:true});
 const source=path.resolve("apps/desktop/native/speech-helper.cs");
 if(fs.existsSync(output)&&fs.statSync(output).mtimeMs>=fs.statSync(source).mtimeMs)return;
 // Add-Type refuses to overwrite an assembly. Remove only this verified build product.
 if(path.dirname(output)!==path.resolve("resources/platforms/win32-x64/runtime"))throw new Error("Unexpected speech output");
 fs.rmSync(output,{force:true});
 const result=spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-File",path.resolve("scripts/prepare-speech.ps1"),"-Source",source,"-Output",output],{encoding:"utf8",windowsHide:true});
 if(result.status!==0)throw new Error(result.stderr||result.stdout||"Speech build failed");
}
