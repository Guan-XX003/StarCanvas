// Exercise production upload paths with synthetic bytes and no outbound requests.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const net = require('../electron/main/net/proxy-fetch.cjs');
const log = require('../electron/main/logging.cjs');
log.appendDesktopLog=()=>{};
let status=206, mime='image/png', body='x';
net.proxyHttpRequest=async(url,options)=>{
  assert.equal(options.headers.Range,'bytes=0-0');
  return {status,headers:[['content-type',mime]],bodyBase64:Buffer.from(body).toString('base64')};
};
const {uploadToQiniuS3,uploadToTos}=require('../electron/main/uploaders/cloud-storage.cjs');
const {uploadToCustomPublicHost}=require('../electron/main/uploaders/custom-host.cjs');
const {validatePublicMediaUrl}=require('../electron/main/uploaders/anonymous-hosts.cjs');
const host='https://files.example.invalid';
const config={accessKey:'synthetic',secretKey:'synthetic',bucket:'fixture',endpoint:'objects.example.invalid',publicBaseUrl:host};
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const payload={kind:'image',mime:'image/png',filename:'sample.png',bytes,qiniu:config,tos:config,
  customUpload:{endpoint:host+'/upload',fileField:'fileToUpload',fields:'reqtype=fileupload\ntime=1h',resultPath:'data.url'}};
global.fetch=async(url,init)=>{
  if(init.method==='PUT'){assert.deepEqual(init.body,bytes);return new Response('ok')}
  assert.equal(init.method,'POST');
  assert.equal(init.body.get('time'),'1h');
  assert.deepEqual(Buffer.from(await init.body.get('fileToUpload').arrayBuffer()),bytes);
  return Response.json({data:{url:host+'/file.png'}});
};
test('custom and both object stores accept a reachable file',async()=>{
  for(const send of [uploadToCustomPublicHost,uploadToQiniuS3,uploadToTos]){
    const result=await send(payload);
    assert.equal(result.ok,true);
    assert.ok(result.url.startsWith('https://'));
  }
});
test('direct links reject a login page returned with status 200',async()=>{
  status=200; mime='text/html; charset=utf-8';body='<html>Login</html>';
  await assert.rejects(uploadToCustomPublicHost(payload),/网页|HTML|html/);
});
test('a failed Qiniu URL check cannot claim success',async()=>{
  status=403;mime='application/xml';body='Denied';
  await assert.rejects(uploadToQiniuS3(payload),/403|直链/);
});
test('missing media is rejected',async()=>{
  status=200; mime='image/png';body='';
  await assert.rejects(validatePublicMediaUrl(host+'/empty.png'),/empty/);
});
test('a missing configured field cannot fall back to another URL',async()=>{
  status=206;mime='image/png';body='x';
  await assert.rejects(uploadToCustomPublicHost({...payload,customUpload:{...payload.customUpload,resultPath:'data.wrong'}}),/结果路径/);
});
test('reject JSON errors but allow generic binary file delivery',async()=>{
  status=200;mime='application/problem+json';body='{}';
  await assert.rejects(validatePublicMediaUrl(host+'/file.png','image'),/JSON/);
  mime='application/octet-stream';body='binary';
  assert.ok((await validatePublicMediaUrl(host+'/file.png','image')).ok);
});
