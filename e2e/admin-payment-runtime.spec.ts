import { expect, test } from '@playwright/test';

test('Admin processor control reads active PayPal and requires confirmation to change it', async ({page}) => {
  const user = {id:'11111111-1111-4111-8111-111111111111',email:'test-admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
  const actions: string[] = [];
  await page.addInitScript(user => {
    const enc = (v: unknown) => btoa(JSON.stringify(v)).replace(/=/g, '').replace(/\+/g,'-').replace(/\//g,'_');
    const exp = Math.floor(Date.now()/1000)+3600;
    localStorage.setItem('sb-guest-fixture-auth-token',JSON.stringify({access_token:`${enc({alg:'HS256',typ:'JWT'})}.${enc({sub:user.id,exp,role:'authenticated'})}.synthetic`,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user}));
    localStorage.setItem('zonyx-account-mode','admin');
  },user);
  await page.route('**/*',r => ['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort());
  await page.route('**guest-fixture.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path.endsWith('/auth/v1/user')) body = user;
    if (path.endsWith('/get_my_account_capabilities')) body = [{profile_id:'fixture-admin',can_guest:true,can_host:true,can_admin:true}];
    if (path.endsWith('/admin-payment-runtime')) {
      const {action} = route.request().postDataJSON();
      actions.push(action);
      expect(action).toBe('read');
      body = {active_provider:'paypal',version:1,providers:[{id:'paypal',status:'ready',activatable:true},{id:'square',status:'not ready',activatable:false}]};
    }
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto('/admin-dashboard');
  await page.getByRole('tab',{name:'ZONYX Pay',exact:true}).click();
  await expect(page.getByRole('region',{name:'ZONYX Pay configuration'})).toContainText('Active processor: paypal');
  const select = page.getByLabel('Processor',{exact:true});
  expect(await select.locator('option[value=square]').evaluate((option: HTMLOptionElement)=>option.disabled)).toBe(true);
  await expect(page.getByRole('button',{name:'Set active processor'})).toBeDisabled();
  await select.selectOption('none');
  await page.getByRole('button',{name:'Set active processor'}).click();
  await expect(page.getByRole('alertdialog')).toContainText('This blocks new transactions.');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('alertdialog')).not.toBeVisible();
  expect(actions.length).toBeGreaterThan(0);
  expect(actions.every(a => a==='read')).toBe(true);
});
