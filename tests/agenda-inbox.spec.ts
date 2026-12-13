import {expect, test} from '@playwright/test';
import {openSupervisor, readSupervisor} from '../tools/test-profile.mjs';

const project = '5fa9fc6f-15a6-4701-8da5-15338c6440f2';
const surveyProject = '72f84201-c001-4000-8000-000000000001';
const expectedMetadata = ['assessmentId','datasetId','eventCode','projectId','senderKind','taskCode','taskId','taskProjectId'];
const note = '5e6f1414-aed8-4ad9-adc2-f05fc4210856';
const noteLegacy = '5e6f1414-aed8-4ad9-adc2-f05fc4210857';
const task = 'b4e7e7e5-bbef-44c6-b643-13cffbe6038c';
const dataset = '17e79987-2517-4eb7-ba5a-c4084e33099c';

for (const width of [1440,390]) {
  test('Lịch quay lại đúng tuần, lọc và hồ sơ nhận focus tại '+width+' px',async ({page})=>{
    await page.setViewportSize({width,height:width===390?844:900});
    await openSupervisor(page);
    await page.goto('/#/'+project);
    const calendar = page.getByRole('heading',{name:'Lịch giám sát'});
    await expect(calendar).toBeVisible();
    const week = page.getByTestId('agenda-week');
    const original = await week.innerText();
    await page.getByRole('button',{name:'Tuần sau'}).click();
    await page.getByRole('button',{name:'Lịch danh sách'}).click();
    const selected = await week.innerText();
    expect(selected).not.toBe(original);
    const link = page.getByTestId('survey-task').filter({hasText:'Mã #b4e7'});
    await link.click();
    await expect(page).toHaveURL(new RegExp('/survey/'+task+'$'));
    await expect(page.getByRole('heading',{level:1})).toBeFocused();
    await page.goBack();
    await expect(calendar).toBeVisible();
    await expect(week).toHaveText(selected);
    await expect(page.getByRole('button',{name:'Lịch danh sách'})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'Hôm nay'}).click();
    await expect(week).toHaveText(original);
    if (width===390) {
      const jump = page.getByRole('button',{name:'Đến Cần duyệt'});
      await expect(jump).toBeInViewport();
      await jump.click();
      await expect(page.getByRole('heading',{name:'Cần duyệt'})).toBeFocused();
    }
      await page.getByRole('combobox',{name:'Dự án',exact:true}).selectOption(surveyProject);
    await expect(page).toHaveURL(new RegExp('/'+surveyProject+'$'));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  });
}

test('Thông báo đọc API thật và kiểm điều hướng theo scope có dữ liệu kiểm soát',async ({page})=>{
  await openSupervisor(page);
  const observed = await readSupervisor(page,'/api/v1/notifications?limit=100');
  expect(observed.status).toBe(200);
  expect(observed.body.items).toEqual(expect.any(Array));
  for (const row of observed.body.items) {
    expect(Object.keys(row.metadata).sort()).toEqual(expectedMetadata);
    const detail = await readSupervisor(page,'/api/v1/notifications/'+row.id);
    expect(detail.status).toBe(200);
    expect(Object.keys(detail.body.metadata).sort()).toEqual(expectedMetadata);
  }
  test.info().annotations.push({type:'dữ liệu API thật',description:observed.body.items.length+' thông báo trong phiên Sup'});
  const emptyMetadata = Object.fromEntries(expectedMetadata.map(key=>[key,null]));
  const assessed = {
    id:note,message:'Đã tiếp nhận kết quả khảo sát',read:false,occurredAt:'2026-12-05T01:30:00Z',version:'bm90ZQ==',
    metadata:{...emptyMetadata,eventCode:'DATASET_ASSESSED',taskId:task,taskCode:'KS-43',datasetId:dataset,taskProjectId:project},
  };
  const legacy = {...assessed,id:noteLegacy,message:'Hồ sơ từ hệ thống cũ',metadata:emptyMetadata,read:true};
  await page.route('**/api/v1/notifications**',async route=>{
    const requested = new URL(route.request().url()).pathname;
    const row = requested.includes(noteLegacy) ? legacy : assessed;
    if (requested.endsWith('/read')) {
      expect(route.request().headers()['if-match']).toBe('"'+row.version+'"');
      expect(route.request().headers()['x-csrf-token']).toBeTruthy();
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      row.read = true;
      await route.fulfill({json:row});
    } else if (requested.endsWith('/scope')) {
      await route.fulfill({json:row===legacy ?
        {classification:'UNRESOLVED',sourceKind:'SurveyTask',sourceId:task,taskId:task,taskProjectId:project} :
        {classification:'VERIFIED',sourceKind:'SurveyTask',sourceId:task,taskId:task,taskProjectId:project,datasetId:dataset}});
    } else {
      await route.fulfill({json:requested.endsWith('/notifications')?{items:[assessed,legacy],asOf:'2026-12-05T02:00:00Z'}:row});
    }
  });
  await page.goto('/#/'+surveyProject+'/notifications/'+note);
  await expect(page.getByText('Mã nhiệm vụ KS-43')).toBeVisible();
  await page.getByRole('button',{name:'Đánh dấu đã đọc'}).click();
  await expect(page.getByText('Đã đọc',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:/Xem video & phân tích AI/}).click();
  await expect(page).toHaveURL(new RegExp('/'+project+'/dataset/'+dataset+'$'));
  await expect(page.getByRole('heading',{name:'Lượt phân tích video'})).toBeVisible();
  await page.goto('/#/'+surveyProject+'/notifications/'+noteLegacy);
  await expect(page.getByText('Hồ sơ từ hệ thống cũ')).toBeVisible();
  await expect(page.getByText('Mã nhiệm vụ KS-43')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Mở nhiệm vụ khảo sát'})).toHaveAttribute('href','#/'+project+'/survey/'+task);
});

test('Hai lượt cùng ngày mở đúng ID và lượt thiếu tồn tại có đường quay lại',async ({page})=>{
  await openSupervisor(page);
  const plan = '7851f7ed-edda-4fb1-b6e0-620c77557740';
  const day = await page.evaluate(()=>{
    const date = new Date(Date.now()+7*3600000);
    return date.toISOString().slice(0,10);
  });
  const occurrences = ['7851f7ed-edda-4fb1-b6e0-620c77557741','7851f7ed-edda-4fb1-b6e0-620c77557742'].map((id,index)=>({
    id,plannedStartAt:day+'T0'+(8+index)+':00:00+07:00',status:'PLANNED',version:'version-'+(index+1),
  }));
  await page.route('**/api/v1/projects/'+project+'/survey-plans?*',route=>route.fulfill({json:{items:[{id:plan}]}}));
  await page.route('**/api/v1/survey-plans/'+plan,route=>route.fulfill({json:{
    projectId:project,id:plan,status:'PLANNED',plannedAt:occurrences[0].plannedStartAt,occurrences,
  }}));
  await page.goto('/#/'+project);
  const links = page.getByRole('link',{name:/Kế hoạch bay/});
  await expect(links).toHaveCount(2);
  for (const occurrence of occurrences) {
    const href = '#/'+project+'/plan/'+plan+'/'+occurrence.id;
    await page.locator('a[href="'+href+'"]').click();
    await expect(page.getByRole('heading',{name:'Thông tin lượt bay'})).toBeVisible();
    await expect(page.locator('a[aria-current="page"][href="'+href+'"]')).toBeVisible();
    await page.getByRole('link',{name:'Về lịch giám sát'}).click();
    await expect(links).toHaveCount(2);
  }
  await page.goto('/#/'+project+'/plan/'+plan+'/7851f7ed-edda-4fb1-b6e0-620c77557749');
  await expect(page.getByText('Lượt bay không còn trong kế hoạch này.')).toBeVisible();
  await page.getByRole('link',{name:'Mở kế hoạch bay'}).click();
  await expect(page.getByRole('heading',{name:'Thông tin kế hoạch'})).toBeVisible();
});
