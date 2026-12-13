import {test,expect} from '@playwright/test';
import {attachStudio,demoAccounts,openStudioRole,openSupervisor,readSupervisor,studioOrigin,supOrigin,testProfile} from '../tools/test-profile.mjs';

const docker = testProfile.environment === 'docker';
const environmentLabel = docker ? 'Docker' : 'Ubuntu demo';

test(environmentLabel+' · Sup tạo dự án, PM trình tuyến, Sup duyệt rồi PM giao Operator',async({context,page})=>{
 test.skip(testProfile.name==='ubuntu','Cần hồ sơ thử có quyền tạo dự án');
 test.setTimeout(120000);
 const accounts=await demoAccounts();
 if(docker) await attachStudio(context,accounts);
 await openSupervisor(page,accounts);
 const pdfFixture=process.env.RG_LOCAL_PDF||'E:/RoadGuard-AI-LocalTest/RoadGuard-FE-FT95/assets/handover-demo/RG-DEMO-KENH-DONG-handover-DEMO.pdf';
 const routeFixture=process.env.RG_LOCAL_ROUTE||'E:/RoadGuard-AI-LocalTest/RoadGuard-FE-FT95/assets/routes/1123.centerline-smoothed.geojson';
 const actor=await context.newPage();
 async function role(role:string,step:string,project=''){
   if(!docker) return openStudioRole(actor,accounts,role,{project,step});
   await actor.goto(studioOrigin+'/?'+new URLSearchParams({role,step,project}));
   await expect(actor.locator('#role-workflow')).toBeVisible({timeout:15000});
   await expect(actor.locator('#active-account')).toContainText(role);
   if(project&&role!=='OPERATOR')await expect(actor.locator('#project')).toHaveValue(project);
 }
 async function submit(form:string,match:string){
  const receipt=actor.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(match),{timeout:75000});
  await actor.locator('#'+form+' button[type=submit]').click();
  const response=await receipt.catch(async()=>{throw Error(await actor.locator('#survey-status').innerText());});
  expect(response.status(),(await response.text()).slice(0,300)).toBeLessThan(300);
  return response.json();
 }
 const resumeProject=process.env.RG_LOCAL_PREPARED_PROJECT;
 let projectId:string;
 let projectCode:string;
 if(resumeProject){
   projectId=resumeProject;
   projectCode='WEB-'+projectId.slice(0,8);
 }else{
 await page.getByRole('link',{name:'Tạo dự án mới',exact:true}).click();
 const code=(docker ? 'WEB-' : 'WEB-DEMO-')+Date.now().toString(36).toUpperCase();
 projectCode=code;
 await page.getByLabel('Tên dự án').fill('Kiểm thử tuyến '+code);
 await page.getByLabel('Mã dự án').fill(code);
 const pm=page.getByRole('option',{name:/pm-kenh-dong/i});await expect(pm).toHaveCount(1);
 const managerName=(await pm.textContent())!.trim();
 const managerId=(await pm.getAttribute('value'))!;
 await page.getByLabel('Quản lý dự án phụ trách').selectOption(managerId);
 await page.getByLabel('Ngày bàn giao').fill('2026-01-01');
 await page.getByLabel('Ngày hết bảo hành').fill('2025-12-31');
 await page.getByLabel('Tệp biên bản bàn giao (PDF)').setInputFiles(pdfFixture);
 const received=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/projects',{timeout:65000});
 void received.catch(()=>{});
 await page.getByRole('button',{name:'Lưu dự án'}).click();
 await expect(page.getByRole('alert')).toContainText('Ngày hết bảo hành');
 await page.getByLabel('Ngày hết bảo hành').fill('2028-01-01');
 let completed=false;
 let creates=0;
 const verifiedReads:Promise<{status:string;fileId:string}>[]=[];
 let uploadBeforeCreate:typeof verifiedReads=[];
 page.on('response', response=>{
   const path=new URL(response.url()).pathname;
   if(response.ok()&&/^\/api\/v1\/uploads\/[^/]+\/complete$/.test(path)) completed=true;
   if(completed&&response.ok()&&/^\/api\/v1\/uploads\/[^/]+$/.test(path)&&response.request().method()==='GET'){
     verifiedReads.push(response.json());
   }
 });
 page.on('request', request=>{
   if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/v1/projects'){
     creates++;
     uploadBeforeCreate=[...verifiedReads];
   }
 });
 if(docker){
   const storagePart=(url:URL)=>url.port==='39001' && url.searchParams.has('partNumber');
   let missingTag=false;
   await page.route(storagePart,async route=>{
     if(route.request().method()!=='PUT'||missingTag){await route.continue();return;}
     const response=await route.fetch();
     expect(response.ok()).toBe(true);
     const headers=response.headers();
     delete headers.etag;
     await route.fulfill({response,headers});
     missingTag=true;
   });
   await page.getByRole('button',{name:'Lưu dự án'}).click();
   await expect(page.getByRole('alert')).toContainText('không đọc được ETag');
   expect(creates).toBe(0);
   await expect(page.getByLabel('Tên dự án')).toHaveValue('Kiểm thử tuyến '+code);
   await page.unroute(storagePart);
   await page.getByRole('button',{name:'Lưu dự án'}).evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
 }else {
   await page.getByRole('button',{name:'Lưu dự án'}).click();
 }
 const creation=await received.catch(async()=>{throw Error(await page.getByRole('alert').innerText({timeout:3000}));});
 expect(creation.status(),(await creation.text()).slice(0,300)).toBe(201);
 expect(creates).toBe(1);
 const verified=(await Promise.all(uploadBeforeCreate)).find(upload=>upload.status==='VERIFIED');
 expect(verified?.fileId).toBeTruthy();
 expect(creation.request().postDataJSON().handoverFileIds).toEqual([verified?.fileId]);
 ({projectId}=await creation.json());
 await expect(page.getByRole('heading',{name:'Kiểm thử tuyến '+code})).toBeVisible();
 await page.reload();
 const pdf=page.getByRole('link',{name:'Xem PDF bàn giao'});
 await expect(pdf).toBeVisible();
 const stored=await readSupervisor(page,(await pdf.getAttribute('href'))!,{binary:true});
 expect(stored.status).toBe(200);
 expect(stored.headers['content-type']).toContain('application/pdf');
 expect(stored.body.prefix).toBe('%PDF-');
 await expect(page.getByRole('region',{name:'Quản lý dự án chính'}).getByText(managerName,{exact:true})).toBeVisible();
 expect(creation.request().postDataJSON().primaryPmId).toBe(managerId);
 console.log('LOCAL_PROJECT='+projectId+' PDF='+verified?.fileId+' STATE=VERIFIED BROWSER_ETAG=read');
 if(process.env.RG_PREPARE_PROJECT==='1')return;
 }
 const base=supOrigin+'/api/v1/projects/'+projectId;
 const returned='Bổ sung bề rộng mặt đường cho bài nghiệm thu';
 let alreadyReturned=false;
 let draftId=process.env.RG_LOCAL_PREPARED_DRAFT;
 if(draftId){
   expect(docker && resumeProject,'Chỉ tiếp tục draft trên dự án thử Docker đã chỉ định').toBeTruthy();
   const existing=await readSupervisor(page,base+'/road-geometry-submission');
   expect(existing.status).toBe(200);
   expect(existing.body).toMatchObject({draftId,currentReview:{number:1}});
   alreadyReturned=existing.body.currentReview.outcome==='REJECTED';
   expect(existing.body.currentReview).toMatchObject(alreadyReturned
     ? {outcome:'REJECTED',rejectionReason:returned}
     : {outcome:'SUBMITTED'});
 }else{
   await role('PM','draft-route',projectId);
   await actor.locator('#route-code').fill('R-'+projectCode);
   await actor.locator('#route-file').setInputFiles(routeFixture);
   await actor.locator('#road-width').fill('12');
   const submitted=await submit('draft-route','/submit');
   draftId=submitted.draftId;
   await expect(actor.locator('#survey-status')).toContainText('Đã gửi');
 }
 await page.goto(supOrigin+'/#/'+projectId+'/geometry');
 if(!alreadyReturned)await expect(page.getByText('Chờ giám sát duyệt',{exact:true})).toBeVisible();
 if(process.env.RG_PREPARE_ROUTE==='1'){
   console.log('LOCAL_PROJECT='+projectId+' DRAFT='+draftId+' SUP_REVIEW='+page.url());
   return;
 }
 if(docker){
   if(!alreadyReturned){
     await page.getByLabel('Lý do quyết định').fill(returned);
     const rejected=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/'+draftId+'/reject'));
     await page.getByRole('button',{name:'Trả lại quản lý dự án'}).click();
     expect((await rejected).ok()).toBe(true);
     await expect(page.getByRole('status').getByText('Đã trả lại tim tuyến.',{exact:true})).toBeVisible();
   }
   const firstReview=(await readSupervisor(page,base+'/road-geometry-submission')).body;
   expect(firstReview.currentReview).toMatchObject({number:1,outcome:'REJECTED',rejectionReason:returned});
   await role('PM','draft-route',projectId);
   await actor.locator('#route-code').fill('R-'+projectCode);
   await actor.locator('#route-file').setInputFiles(routeFixture);
   await actor.locator('#road-width').fill('14');
   const revised=await submit('draft-route','/submit');
   expect(revised).toMatchObject({draftId,currentReview:{number:2,outcome:'SUBMITTED'},previousRejection:{number:1,rejectionReason:returned}});
   await page.reload();
   await expect(page.getByText('Chờ giám sát duyệt',{exact:true})).toBeVisible();
 }
 await page.getByLabel('Ngày hiệu lực').fill('2026-01-01');
 await page.getByLabel('Lý do quyết định').fill('Kiểm thử luồng trình tuyến trên '+environmentLabel);
 const approved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/'+draftId+'/confirm'));
 await page.getByRole('button',{name:'Xác nhận tim tuyến'}).click();const res=await approved;
 expect(res.status(),(await res.text()).slice(0,350)).toBeLessThan(300);
 const {routeVersionId}=await res.json();
 await page.reload();await expect(page.getByText('Đã xác nhận',{exact:true})).toBeVisible();
 await role('PM','publish-segments',projectId);const published=await submit('publish-segments','/publish');
 const segmentSetId=published.id;
 await expect(actor.locator('#survey-status')).toContainText('Đã công bố');
 const operator=actor.locator('#eligible-operator option').filter({hasText:/operator-kenh-dong/i});await expect(operator).toHaveCount(1);
 await actor.locator('#eligible-operator').selectOption(await operator.getAttribute('value')||'');
 await submit('add-operator','/members');
 const member=actor.locator('#assigned-operator option').filter({hasText:/operator-kenh-dong/i});
 await expect(member).toHaveCount(1);await actor.locator('#assigned-operator').selectOption(await member.getAttribute('value')||'');
 const {id:task}=await submit('assign-survey','/survey-tasks');
 const details=await readSupervisor(page,'/api/v1/survey-tasks/'+task);
 expect(details.status).toBe(200);
 const savedTask=details.body;
 expect(savedTask.projectId).toBe(projectId);
 expect(savedTask.scope).toContainEqual(expect.objectContaining({routeVersionId,segmentSetId}));
 const pkg=await readSupervisor(page,base+'/geometry-package?'+new URLSearchParams({routeVersionId,segmentSetId}));
 expect(pkg.ok).toBe(true);
 expect(pkg.body).toMatchObject({projectId,route:{routeVersionId},segmentSet:{id:segmentSetId}});
 await role('OPERATOR','survey-operator',projectId);await actor.locator('#operator-task').selectOption(task);
 await expect(actor.locator('#operator-task')).toHaveValue(task);
 console.log('LOCAL_PROJECT='+projectId+' DRAFT='+draftId+' ROUTE='+routeVersionId+' SEGMENTS='+segmentSetId+' TASK='+task);
 if(docker){
   await role('CREW','repair-studio');
   await actor.reload();
 }else{
   await openStudioRole(actor,accounts,'CREW');
 }
 await expect(actor.locator('#active-account')).toContainText('CREW');
 await page.reload();await expect(page.getByRole('heading',{name:'Tuyến & Phạm vi bảo hành',exact:true})).toBeVisible();
});
