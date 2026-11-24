import type { Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
/** Rendering errors fail immediately; only transient Windows file replacement is retried. */
export async function qualityImage(page: Page, relative: string) {
  const file=path.resolve(relative),root=path.resolve("docs/quality");
  if(path.dirname(file)!==root||!/^[-a-z]+\.png$/.test(path.basename(file)))throw Error("Unexpected QA image path");
  const pixels=await page.screenshot();
  if(pixels.length>16*1024**2)throw Error("QA image exceeds 16 MiB");
  const temporary=path.join(root,`.${path.basename(file)}.${randomUUID()}.tmp`);
  await fs.mkdir(root,{recursive:true});
  await fs.writeFile(temporary,pixels,{flag:"wx"});
  try{
    for(let attempt=0; ;attempt++){
      try{await fs.rename(temporary,file);break;}
      catch(error){
        const code=(error as NodeJS.ErrnoException).code;
        if(process.platform!=="win32"||attempt>=5||!code||!["EBUSY","EPERM","EACCES","UNKNOWN"].includes(code))throw error;
        await new Promise(resolve=>setTimeout(resolve,150));
      }
    }
  }finally{await fs.unlink(temporary).catch(error=>{if(error.code!=="ENOENT")throw error;});}
}
