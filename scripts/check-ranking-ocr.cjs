// Read-only OCR verification for a user-owned, local screenshot.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createWorker}=require('tesseract.js');
const {parseRecognition}=require('../admin-ranking.js');

async function verify(file){
  const stat=fs.statSync(file);
  if(!stat.isFile()||stat.size>20*1024*1024)throw Error('20 MB以下の画像ファイルを指定してください。');
  const languageDir=fs.mkdtempSync(path.join(os.tmpdir(),'swim-ranking-ocr-'));
  let worker;
  try{
    for(const language of ['jpn','eng']){
      const packagePath=require.resolve('@tesseract.js-data/'+language+'/package.json');
      const dictionary=language+'.traineddata.gz';
      fs.copyFileSync(path.join(path.dirname(packagePath),'4.0.0_best_int',dictionary),path.join(languageDir,dictionary));
    }
    worker=await createWorker('jpn+eng',1,{langPath:languageDir,cacheMethod:'none'});
    const {data}=await worker.recognize(file);
    const parsed=parseRecognition(data);
    console.log(JSON.stringify(parsed,null,2));
  }finally{
    try{if(worker)await worker.terminate();}
    finally{fs.rmSync(languageDir,{recursive:true,force:true});}
  }
}

if(process.argv.length!==3){
  console.error('使い方: node scripts/check-ranking-ocr.cjs <画像ファイル>');
  process.exitCode=2;
}else{
  verify(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1;});
}
