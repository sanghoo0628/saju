import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeCache } from '../../src/server/runtime-cache';
import { beginGrobleCheckout } from '../../src/lib/groble-checkout';
import { parseServerEnv, ConfigurationError } from '../../src/lib/env/schema';

const config = { APP_ENV:'preview', NEXT_PUBLIC_APP_URL:'https://app.example.test',
  PAYMENTS_ENABLED:'true', DATABASE_URL:'postgresql://localhost/fixture',
  GROBLE_PAYMENT_URL:'https://groble.im/payment/product', GROBLE_PRODUCT_ID:'product',
  GROBLE_WEBHOOK_SECRET:'fixture-secret' };
test('live payments require complete server configuration and never permit mock mode', () => {
  assert.equal(parseServerEnv(config).PAYMENTS_ENABLED, true);
  for (const key of ['DATABASE_URL','GROBLE_PAYMENT_URL','GROBLE_PRODUCT_ID','GROBLE_WEBHOOK_SECRET'])
    assert.throws(() => parseServerEnv({...config,[key]:''}), ConfigurationError);
  assert.throws(() => parseServerEnv({...config,MOCK_PAYMENTS_ENABLED:'true'}), ConfigurationError);
  assert.throws(() => parseServerEnv({...config,GROBLE_PAYMENT_URL:'https://groble.im.attacker.test/payment/product'}), ConfigurationError);
});
test('concurrent cold starts share initialization, failure can retry', async () => {
  let calls=0;
  const get=createRuntimeCache(async()=>{ calls++; if(calls===1) throw new Error('fixture'); return {handle:()=>calls}; });
  const first=get(); assert.equal(get(),first);
  await assert.rejects(first);
  const next=get(); assert.notEqual(next,first);
  assert.equal(get(),next);
  assert.equal((await next).handle(),2);
  assert.equal(calls,2);
});
test('checkout saves only the current user order before leaving and does not confirm payment', () => {
  const events:string[]=[];
  const options = {enabled:true,userId:'alice',state:{kind:'payment_required' as const,orderId:'order',amountKrw:500 as const,
    checkoutUrl:'https://groble.im/payment/product?ref=random-token'},
    save:(user:string,id:string)=>{events.push(`save:${user}:${id}`);return {kind:'saved'};},
    navigate:(url:string)=>{events.push(`navigate:${url}`);} };
  assert.equal(beginGrobleCheckout(options),'');
  assert.deepEqual(events,['save:alice:order','navigate:https://groble.im/payment/product?ref=random-token']);
  events.length=0;
  for(const change of [{enabled:false},{state:{kind:'idle' as const}},{save:()=>({kind:'unavailable'})},
    {state:{...options.state,checkoutUrl:'https://attacker.test/payment/product'}}]) {
    assert.notEqual(beginGrobleCheckout({...options,...change}),'');
    assert.equal(events.some(e=>e.startsWith('navigate:')),false);
    events.length=0;
  }
});
