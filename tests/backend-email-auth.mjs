import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { handleRequest } from '../server/api.mjs';
import { digest } from '../server/security.mjs';

class D1Adapter {
  constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec('PRAGMA foreign_keys=ON');this.tail=Promise.resolve();}
  prepare(sql){const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:db.sqlite.prepare(sql).all(...this.args)};},async run(){const result=db.sqlite.prepare(sql).run(...this.args);return {meta:{changes:Number(result.changes)}};}};}
  async batch(statements){const job=this.tail.then(async()=>{this.sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());this.sqlite.exec('COMMIT');return results;}catch(error){this.sqlite.exec('ROLLBACK');throw error;}});this.tail=job.catch(()=>{});return job;}
}
async function fixture(t){
  const db=new D1Adapter(),folder=new URL('../drizzle/',import.meta.url),messages=[];
  for(const file of (await readdir(folder)).filter(f=>f.endsWith('.sql')).sort())db.sqlite.exec(await readFile(new URL(file,folder),'utf8'));
  const env={DB:db,AUTH_SECRET:'email-test-secret-at-least-thirty-two-characters',RESEND_API_KEY:'re_test-fixture-key',AUTH_EMAIL_FROM:'루나앤슬립 <auth@example.test>'};
  t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(options.body);messages.push(body);return Response.json({id:'test-message-id'});});
  t.after(()=>db.sqlite.close());
  async function request(path,method='POST',data={},ip='192.0.2.1',extra={}){
    const response=await handleRequest(new Request('https://shop.test'+path,{method,headers:{origin:'https://shop.test','x-luna-request':'1','content-type':'application/json','cf-connecting-ip':ip,...extra},body:method==='GET'?undefined:JSON.stringify(data)}),env);
    return {status:response.status,data:await response.json(),headers:response.headers};
  }
  const send=async(mail='new@example.test',ip)=>request('/api/auth/email/send','POST',{email:mail},ip);
  const verify=async(sent,mail='new@example.test',ip)=>request('/api/auth/email/verify','POST',{email:mail,challengeId:sent.data.challengeId,code:messages.at(-1).text.match(/\b\d{6}\b/)[0]},ip);
  const registration=(token,mail='new@example.test')=>({email:mail,password:'test-customer-password!',name:'가입 테스트',acceptTerms:true,acceptPrivacy:true,emailVerificationToken:token});
  return {db,env,messages,request,send,verify,registration};
}

test('회원가입은 이메일 인증을 거쳐야 하며 인증 완료 토큰은 한 번만 사용된다',async t=>{
  const {db,messages,request,send,verify,registration}=await fixture(t);
  const unchecked=await request('/api/auth/register','POST',registration(undefined));
  assert.equal(unchecked.status,400);assert.equal(unchecked.data.error.code,'EMAIL_VERIFICATION_REQUIRED');
  const sent=await send();assert.equal(sent.status,200);assert.equal(sent.data.resendAfter,60);assert.equal(messages.length,1);
  assert.doesNotMatch(JSON.stringify(sent.data),/\b\d{6}\b/);
  const stored=db.sqlite.prepare('SELECT * FROM email_challenges').get();
  assert.equal(stored.code_hash.length,64);assert.notEqual(stored.code_hash,messages[0].text.match(/\b\d{6}\b/)[0]);
  const verified=await verify(sent);assert.equal(verified.status,200);
  const token=verified.data.verificationToken;
  const proof=db.sqlite.prepare('SELECT * FROM email_verifications').get();assert.equal(proof.token_hash,await digest(token));assert.notEqual(proof.token_hash,token);
  const user=await request('/api/auth/register','POST',registration(token));assert.equal(user.status,200);assert.equal(user.data.user.authMethod,'email');assert.match(user.headers.get('set-cookie'),/HttpOnly/);
  assert.ok(db.sqlite.prepare('SELECT email_verified_at FROM users').get().email_verified_at);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) count FROM email_verifications').get().count,0);
  assert.equal((await request('/api/auth/register','POST',registration(token))).status,400);
  assert.equal((await request('/api/auth/email/check','POST',{email:'NEW@EXAMPLE.TEST'})).data.available,false);
  assert.equal((await send()).data.error.code,'EMAIL_IN_USE');
  assert.equal((await request('/api/auth/login','POST',registration(token))).status,200);
});

test('인증번호 오입력 5회·만료·재발송 제한과 다른 이메일 사용을 차단한다',async t=>{
  const {db,request,send,verify,messages}=await fixture(t);
  const sent=await send();assert.equal((await send()).data.error.code,'EMAIL_COOLDOWN');
  const valid=messages[0].text.match(/\b\d{6}\b/)[0],wrong=valid==='000000'?'999999':'000000';
  assert.equal((await request('/api/auth/email/verify','POST',{email:'other@example.test',challengeId:sent.data.challengeId,code:valid})).data.error.code,'EMAIL_CODE_EXPIRED');
  for(let i=0;i<5;i++)assert.equal((await request('/api/auth/email/verify','POST',{email:'new@example.test',challengeId:sent.data.challengeId,code:wrong})).data.error.code,'INVALID_CODE');
  assert.equal((await verify(sent)).data.error.code,'EMAIL_CODE_LOCKED');
  db.sqlite.prepare('UPDATE email_challenges SET sent_at=?').run(Date.now()-61000);
  const next=await send();assert.equal(next.status,200);assert.notEqual(next.data.challengeId,sent.data.challengeId);
  assert.equal((await verify(sent)).data.error.code,'EMAIL_CODE_EXPIRED');
  db.sqlite.prepare('UPDATE email_challenges SET expires_at=?').run(Date.now()-1);
  assert.equal((await verify(next)).data.error.code,'EMAIL_CODE_EXPIRED');
});

test('동시 인증 확인·동시 가입에서 인증과 계정을 중복 생성하지 않는다',async t=>{
  const {db,request,send,verify,registration}=await fixture(t);
  const sent=await send(),checks=await Promise.all([verify(sent),verify(sent)]);
  assert.equal(checks.filter(x=>x.status===200).length,1);assert.equal(db.sqlite.prepare('SELECT COUNT(*) count FROM email_verifications').get().count,1);
  const token=checks.find(x=>x.status===200).data.verificationToken;
  const results=await Promise.all([request('/api/auth/register','POST',registration(token)),request('/api/auth/register','POST',registration(token))]);
  assert.equal(results.filter(x=>x.status===200).length,1);assert.equal(db.sqlite.prepare('SELECT COUNT(*) count FROM users').get().count,1);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) count FROM email_verifications').get().count,0);
});

test('메일 서비스 설정과 발송 실패 시 가입 우회와 가짜 성공을 허용하지 않는다',async t=>{
  const {db,env,request,send,registration}=await fixture(t);
  env.RESEND_API_KEY='';assert.equal((await request('/api/auth/options','GET')).data.emailVerification.ready,false);
  assert.equal((await send()).data.error.code,'EMAIL_UNAVAILABLE');assert.equal((await request('/api/auth/register','POST',registration('a'.repeat(64)))).status,400);
  env.RESEND_API_KEY='re_test-fixture-key';t.mock.method(globalThis,'fetch',async()=>Response.json({message:'provider rejected'},{status:403}));
  assert.equal((await send()).data.error.code,'EMAIL_SEND_FAILED');assert.equal(db.sqlite.prepare('SELECT COUNT(*) count FROM email_challenges').get().count,0);
  assert.equal((await request('/api/auth/email/check','POST',{email:'fresh@example.test'})).data.available,true);
});

test('이메일별 발송 제한은 다른 IP에서도 공유하고 외부 출처 요청을 거부한다',async t=>{
  const {db,send,request}=await fixture(t);
  for(let i=0;i<5;i++){
    const sent=await send('limited@example.test',`192.0.2.${i+1}`);assert.equal(sent.status,200);
    db.sqlite.prepare('UPDATE email_challenges SET sent_at=?').run(Date.now()-61000);
  }
  assert.equal((await send('limited@example.test','192.0.2.200')).status,429);
  assert.equal((await request('/api/auth/email/send','POST',{email:'another@example.test'},'192.0.2.201',{origin:'https://attacker.test'})).status,403);
});

test('동시에 인증번호를 대입해도 최대 다섯 번만 확인한다',async t=>{
  const {db,send,request,messages,verify}=await fixture(t);
  const sent=await send(),correct=messages[0].text.match(/\b\d{6}\b/)[0],wrong=correct==='000000'?'999999':'000000';
  const attempts=await Promise.all(Array.from({length:12},(_,i)=>request('/api/auth/email/verify','POST',{email:'new@example.test',challengeId:sent.data.challengeId,code:wrong},`192.0.2.${i+10}`)));
  assert.equal(attempts.filter(item=>item.data.error.code==='INVALID_CODE').length,5);
  assert.equal(attempts.filter(item=>item.data.error.code==='EMAIL_CODE_LOCKED').length,7);
  assert.equal(db.sqlite.prepare('SELECT attempts FROM email_challenges').get().attempts,5);
  assert.equal((await verify(sent)).data.error.code,'EMAIL_CODE_LOCKED');
});

test('인증 후 이메일 변경·토큰 만료와 기존 간편 로그인 이메일 중복을 차단한다',async t=>{
  const {db,request,send,verify,registration}=await fixture(t);
  const verified=await verify(await send()),token=verified.data.verificationToken;
  assert.equal((await request('/api/auth/register','POST',registration(token,'changed@example.test'))).data.error.code,'EMAIL_VERIFICATION_REQUIRED');
  db.sqlite.prepare('UPDATE email_verifications SET expires_at=?').run(Date.now()-1);
  assert.equal((await request('/api/auth/register','POST',registration(token))).data.error.code,'EMAIL_VERIFICATION_REQUIRED');
  db.sqlite.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at,terms_accepted_at,auth_method) VALUES ('social-existing','social@example.test','간편회원','social-only','customer',1,1,'google')").run();
  assert.equal((await request('/api/auth/email/check','POST',{email:'social@example.test'})).data.available,false);
  assert.equal((await send('social@example.test')).data.error.code,'EMAIL_IN_USE');
  assert.equal((await request('/api/auth/login','POST',{email:'social@example.test',password:'social-only'})).status,401);
});
