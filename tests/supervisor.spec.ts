import {test,expect} from '@playwright/test';
import {openModule,openSupervisor} from '../tools/test-profile.mjs';

async function openWorkspace(page:import('@playwright/test').Page, projectId?:string){
  await openSupervisor(page);
  await expect(page.getByRole('heading',{name:'Lịch giám sát'})).toBeVisible();
  const project=page.getByRole('combobox',{name:'Dự án'});
  if(projectId){await project.selectOption(projectId);return;}
  if(process.env.RG_SUP_ENV==='ubuntu'){await expect(project).not.toHaveValue('');return;}
  const fixture=project.locator('option').filter({hasText:'Duong Kenh Dong · DKD'});
  await project.selectOption(await fixture.getAttribute('value')||'');
}
test('Dự án → lịch tuần → nhiệm vụ thật → tải lại → quay về',async({page})=>{
  await openWorkspace(page,process.env.RG_SUP_SCHEDULE_PROJECT);
  const entry=page.getByTestId('survey-task').first();
  await expect(entry).toBeVisible({timeout:12000});const link=await entry.getAttribute('href');
  await entry.click();await expect(page).toHaveURL(new RegExp(link!.slice(1)+'$'));
  await expect(page.getByText('Mã nhiệm vụ',{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Sao chép mã nhiệm vụ #'+link!.split('/').pop()!.slice(0,4)})).toBeVisible();
  await page.goBack();await expect(page.getByRole('combobox',{name:'Dự án'})).toBeVisible();
  await page.getByRole('button',{name:'Đăng xuất'}).click();
});
test('Từ nhiệm vụ đến dataset, ảnh lỗi AI và chuyển phát hiện',async({page})=>{
  await openWorkspace(page,process.env.RG_SUP_AI_PROJECT);
  if(process.env.RG_SUP_AI_DATASET){
    const project=await page.getByRole('combobox',{name:'Dự án'}).inputValue();
    await page.goto('/#/'+project+'/dataset/'+process.env.RG_SUP_AI_DATASET);
  }else{
    await page.getByTestId('survey-task').first().click();await page.getByTestId('dataset').first().click();
  }
  await page.getByRole('link',{name:/Xem lượt phân tích/}).first().click();
  await expect(page.getByTestId('detection-gps')).toBeVisible();
  const openMap=page.getByRole('button',{name:'Xem vị trí thiết bị bay trên bản đồ'});
  if(await openMap.isVisible()){
    await openMap.click();
    const map=page.getByRole('region',{name:'Bản đồ vị trí thiết bị bay'});
    await expect(map).toHaveAttribute('data-ready','true',{timeout:20000});
    await expect(map.locator('.maplibregl-marker')).toBeVisible();
    await page.getByRole('button',{name:'Đóng bản đồ'}).click();
  }else{
    await expect(page.getByText(/Chưa có GPS|Không đọc được dữ liệu/)).toBeVisible();
  }
  const imageDialog=page.getByRole('dialog',{name:'Ảnh phát hiện AI'});
  const zoom=page.getByRole('button',{name:'Mở ảnh lớn'});
  await zoom.click();
  await expect(imageDialog).toBeVisible();
  const photo=imageDialog.getByRole('img',{name:'Ảnh phát hiện AI phóng lớn'});
  await expect.poll(()=>photo.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
  const previousSource=await photo.getAttribute('data-detection');
  await page.keyboard.press('Escape');
  await expect(imageDialog).not.toBeVisible();
  await expect(zoom).toBeFocused();
  await expect(page.getByRole('button',{name:'Lỗi trước'})).toBeDisabled();
  const next=page.getByRole('button',{name:'Lỗi sau'});
  if(await next.isEnabled()){
    await next.click();
    await zoom.click();
    await expect(photo).not.toHaveAttribute('data-detection',previousSource!);
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button',{name:'Đăng xuất'}).click();
});
test('Đọc bản trình và chọn đoạn tuyến',async({page})=>{
 await openWorkspace(page,process.env.RG_SUP_GEOMETRY_PROJECT);
 await openModule(page,'Tuyến & Bản đồ 180°','Bản đồ & Hiện trường');
 await expect(page.getByRole('heading',{name:'Tuyến và đoạn'})).toBeVisible();
 const map = page.getByRole('region',{name:'Bản đồ tim tuyến và đoạn đường'});
 const missingMap = page.getByText('Chưa có tọa độ WGS84.',{exact:true})
   .or(page.getByText('Tuyến đang dùng hình học minh họa.',{exact:true}));
 const first=page.getByRole('button',{name:/^Đoạn 1 ·/});await first.click();
 await expect(missingMap.or(map)).toBeVisible();
 if(await map.isVisible()){
   await expect(map).toHaveAttribute('data-ready','true',{timeout:20000});
   await expect(map).not.toHaveAttribute('data-segment','');
   await expect(page.getByRole('button',{name:'Toàn tuyến'})).toBeVisible();
 }
 await expect(first).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('button',{name:'Chọn đoạn 1 trên thước'})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Đăng xuất'}).click();
});
for(const width of [1440,390]){
test('MapLibre vẽ tuyến và đánh dấu đoạn có tọa độ WGS84 ở '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:width===390?844:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  if(width===390) await page.route('https://tiles.openfreemap.org/**',route=>route.fulfill({status:503}));
  const spans=[[[106.700,10.740],[106.702,10.740]],[[106.702,10.740],[106.704,10.740]]];
  const line={type:'LineString',coordinates:[...spans[0],...spans[1].slice(1)]};
  const wgs84Centerline=width===390?undefined:line;
  const ring=[[106.700,10.73996],[106.702,10.73996],[106.702,10.74004],[106.700,10.74004],[106.700,10.73996]];
  const outline=width===390?{type:'MultiPolygon',coordinates:[[[...ring]]]}:{type:'Polygon',coordinates:[ring]};
  const widthProfile=[{fromOffsetMeters:200,toOffsetMeters:280,widthMeters:9},{fromOffsetMeters:280,toOffsetMeters:400,widthMeters:11}];
  await page.route('**/api/v1/projects/**/versions/**/geometry',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),sampleOnly:false,wgs84Centerline,widthProfile:[]}});
  });
  await page.route('**/api/v1/projects/**/geometry-package?*',async route=>{
    const response=await route.fetch();
    const data=await response.json();
    const segments=data.segmentSet.segments.slice(0,2).map((segment:object,index:number)=>({
      ...segment,fromOffsetMeters:index*200,toOffsetMeters:(index+1)*200,
      wgs84Geometry:index===0?outline:{...line,coordinates:spans[index]},
    }));
    await route.fulfill({response,json:{...data,route:{...data.route,sampleOnly:false,wgs84Centerline,widthProfile},segmentSet:{...data.segmentSet,segments}}});
  });
  await openWorkspace(page,process.env.RG_SUP_GEOMETRY_PROJECT);
  await openModule(page,'Tuyến & Bản đồ 180°','Bản đồ & Hiện trường');
  const map=page.getByRole('region',{name:'Bản đồ tim tuyến và đoạn đường'});
  await expect(map).toHaveAttribute('data-ready','true',{timeout:20000});
  await expect(map.locator('canvas')).toBeVisible();
  const zoomIn=map.getByRole('button',{name:'Phóng to bản đồ'});
  const zoomOut=map.getByRole('button',{name:'Thu nhỏ bản đồ'});
  for(const control of [zoomIn,zoomOut]){
    const box=await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await zoomIn.focus();
  await page.keyboard.press('Tab');
  await expect(zoomOut).toBeFocused();
  await expect(map).toHaveAttribute('data-centerline-count','1');
  await expect(map).toHaveAttribute('data-outline-count','2');
  if(width===390) await expect(page.getByText('Chưa tải được nền bản đồ.',{exact:true})).toBeVisible();
  const canvas=map.locator('canvas');
  const {width:mapWidth,height:mapHeight}=(await canvas.boundingBox())!;
  await canvas.click({position:{x:mapWidth*.7,y:mapHeight/2}});
  await expect(page.getByRole('button',{name:/^Đoạn 2 ·/})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Chọn đoạn 2 trên thước'})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:/^Đoạn 1 ·/})).toContainText(/Km \d+\+\d{3}/);
  const firstSegment=page.getByRole('button',{name:/^Đoạn 1 ·/});
  await firstSegment.press('Enter');
  await expect(firstSegment).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Chọn đoạn 1 trên thước'})).toHaveAttribute('aria-pressed','true');
  await expect(map).not.toHaveAttribute('data-segment','');
  await map.evaluate(element=>window.scrollBy(0,element.getBoundingClientRect().top-110));
  await page.locator('.routePanel').screenshot({path:test.info().outputPath('map.png'),animations:'disabled'});
  await page.getByRole('button',{name:'Toàn tuyến'}).click();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
}
test('Thiếu bề rộng giữ tim tuyến và lý trình',async({page})=>{
  const line={type:'LineString',coordinates:[[106.700,10.740],[106.702,10.740]]};
  await page.route('**/api/v1/projects/**/versions/**/geometry',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),sampleOnly:false,wgs84Centerline:line,widthProfile:[]}});
  });
  await page.route('**/api/v1/projects/**/geometry-package?*',async route=>{
    const response=await route.fetch();
    const packet=await response.json();
    const [segment]=packet.segmentSet.segments;
    await route.fulfill({response,json:{...packet,route:{...packet.route,sampleOnly:false,wgs84Centerline:line,widthProfile:[]},
      segmentSet:{...packet.segmentSet,segments:[{...segment,wgs84Geometry:line}]}}});
  });
  await openWorkspace(page,process.env.RG_SUP_GEOMETRY_PROJECT);
  await openModule(page,'Tuyến & Bản đồ 180°','Bản đồ & Hiện trường');
  const map=page.getByRole('region',{name:'Bản đồ tim tuyến và đoạn đường'});
  await expect(map).toHaveAttribute('data-ready','true',{timeout:20000});
  await expect(map).toHaveAttribute('data-outline-count','0');
  await expect(page.getByText(/Thiếu bề rộng đã xác nhận/)).toBeVisible();
  const segment=page.getByRole('button',{name:/^Đoạn 1 ·/});
  await segment.click();
  await expect(segment).toHaveAttribute('aria-pressed','true');
});

for(const fallback of [
  {name:'Hình học minh họa vẫn có danh sách lý trình',kind:'sample',notice:'Hình học minh họa · Hệ tọa độ chưa xác thực',expectNoMap:true},
  {name:'Gói hình học sai phiên bản vẫn đọc đúng bộ đoạn',kind:'version',notice:'Gói hình học không khớp tuyến và bộ đoạn đã chọn.',expectNoMap:false},
  {name:'Thiếu WGS84 vẫn có danh sách lý trình',kind:'missing',notice:'Chưa có tọa độ WGS84.',expectNoMap:true},
]){
test(fallback.name,async({page})=>{
  const project=process.env.RG_SUP_GEOMETRY_PROJECT||'72f84201-c001-4000-8000-000000000001';
  if(fallback.kind==='sample') await page.route('**/api/v1/projects/**/versions/**/geometry',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),sampleOnly:true,crsStatus:'CANDIDATE'}});
  });
  if(fallback.kind==='missing') await page.route('**/api/v1/projects/**/versions/**/geometry',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),sampleOnly:false,crsStatus:null,wgs84Centerline:undefined}});
  });
  let fallbackDetailHits=0;
  await page.route('**/api/v1/projects/**/versions/**/segment-sets/*',async route=>{
    fallbackDetailHits+=1;
    await route.continue();
  });
  await page.route('**/api/v1/projects/**/geometry-package?*',async route=>{
    const response=await route.fetch();
    const packet=await response.json();
    if(fallback.kind==='sample'){
      packet.route.sampleOnly=true;
      packet.route.crsStatus='CANDIDATE';
    }
    if(fallback.kind==='version') packet.route.routeVersionId='00000000-0000-0000-0000-000000000000';
    if(fallback.kind==='missing'){
      packet.route.sampleOnly=false;
      packet.route.crsStatus=null;
      delete packet.route.wgs84Centerline;
      for(const segment of packet.segmentSet.segments) delete segment.wgs84Geometry;
    }
    await route.fulfill({response,json:packet});
  });
  await openSupervisor(page);
  await page.goto('/#/'+project+'/geometry');
  await expect(page.getByRole('heading',{name:'Tuyến & Phạm vi bảo hành'})).toBeVisible({timeout:15000});
  await expect(page.getByText(fallback.notice,{exact:true})).toBeVisible({timeout:15000});
  if(fallback.expectNoMap) await expect(page.getByRole('region',{name:'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);
  if(fallback.kind==='version') expect(fallbackDetailHits).toBeGreaterThanOrEqual(1);
  const segment=page.getByRole('button',{name:/^Đoạn 1 ·/});
  await segment.click();
  await expect(segment).toHaveAttribute('aria-pressed','true');
});
}
for(const width of [1440,390]){
test('MapLibre đọc WGS84 thật của bộ đoạn đã công bố ở '+width+'px', async({page})=>{
  const project=process.env.RG_SUP_GEOMETRY_PROJECT;
  const routeVersionId=process.env.RG_SUP_GEOMETRY_ROUTE_VERSION;
  const segmentSetId=process.env.RG_SUP_GEOMETRY_SEGMENT_SET;
  test.skip(!project||!routeVersionId||!segmentSetId,'Cần dự án, phiên bản và bộ đoạn WGS84 thật.');
  await page.setViewportSize({width,height:width===390?844:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await openWorkspace(page,project);
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/projects/'+project+'/geometry-package');
  await openModule(page,'Tuyến & Bản đồ 180°','Bản đồ & Hiện trường');
  const packetResponse=await response;
  expect(packetResponse.ok()).toBe(true);
  const packet=await packetResponse.json();
  expect(packet).toMatchObject({projectId:project,route:{projectId:project,routeVersionId,sampleOnly:false},
    segmentSet:{id:segmentSetId,routeVersionId,status:'PUBLISHED'}});
  const mapped=packet.segmentSet.segments.filter((segment:{wgs84Geometry?:unknown})=>segment.wgs84Geometry);
  expect(mapped.length).toBeGreaterThan(0);
  const segment=mapped.find((row:{sequence:number})=>row.sequence===2)??mapped[0];
  const map=page.getByRole('region',{name:'Bản đồ tim tuyến và đoạn đường'});
  await expect(map).toHaveAttribute('data-ready','true',{timeout:20000});
  await expect(map).not.toHaveAttribute('data-centerline-count','0');
  await expect(map).not.toHaveAttribute('data-outline-count','0');
  const grid=page.locator('.routeReviewGrid');
  await expect(grid).toHaveAttribute('data-route-version',routeVersionId!);
  await expect(grid).toHaveAttribute('data-segment-set',segmentSetId!);
  const entry=page.getByRole('button',{name:new RegExp('^Đoạn '+segment.sequence+' · Km')});
  await entry.click();
  await expect(map).toHaveAttribute('data-segment',segment.id);
  await expect(page.getByRole('button',{name:'Chọn đoạn '+segment.sequence+' trên thước'})).toHaveAttribute('aria-pressed','true');
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo({top:0,behavior:'instant'});
  });
  await page.screenshot({path:test.info().outputPath('published-map.png'),animations:'disabled',fullPage:true});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
}
test('Phiên Web Supervisor khôi phục được và đăng xuất', async ({page}) => {
  await openSupervisor(page);
  await expect(page.getByRole('heading',{name:'Lịch giám sát'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Lịch giám sát'})).toBeVisible();
  await page.getByRole('button',{name:'Đăng xuất'}).click();
  await expect(page.getByLabel('Email')).toBeVisible();
});

for (const width of [1440, 390]) {
  test('Video xác nhận và khoanh đúng khung khi chuyển phát hiện ở '+width+'px', async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.route('**/api/v1/files/*/preview', async route => {
      const path=new URL(route.request().url()).pathname;
      await route.fulfill({json:{status:'READY',sourceVideoFileId:path.split('/').at(-2),contentPath:path+'/content'}});
    });
    await page.route('**/api/v1/files/*/preview/content', async route => {
      const response=await route.fetch({url:new URL('/media/road.mp4',route.request().url()).href});
      await route.fulfill({response});
    });
    await page.route('**/api/v1/projects/**/ai-jobs/**/detections?*',async route=>{
      const response=await route.fetch();
      const data=await response.json();
      await route.fulfill({response,json:{...data,items:data.items.slice(0,2).map((item:object)=>({...item,typeCode:'POTHOLE'})),hasMore:false}});
    });
    const ordered: string[]=[];
    await page.route('**/api/v1/projects/**/ai-candidates/*',async route=>{
      const response=await route.fetch();
      const data=await response.json();
      if(!ordered.includes(data.detectionId))ordered.push(data.detectionId);
      await route.fulfill({response,json:{...data,typeCode:'POTHOLE',timestampMs:ordered.indexOf(data.detectionId)===0?0:959,
        boundingBox:{x:.2,y:.25,width:.3,height:.25}}});
    });
    await openWorkspace(page,process.env.RG_SUP_AI_PROJECT);
    if(process.env.RG_SUP_AI_DATASET){
      const project=await page.getByRole('combobox',{name:'Dự án'}).inputValue();
      await page.goto('/#/'+project+'/dataset/'+process.env.RG_SUP_AI_DATASET);
    }else{
      await page.getByTestId('survey-task').first().click();await page.getByTestId('dataset').first().click();
    }
    await page.getByRole('link',{name:/Xem lượt phân tích/}).first().click();
    const box=page.getByTestId('video-detection-box').locator('rect');
    const video=page.locator('video');
    await expect(box).toBeVisible({timeout:15000});
    await expect(page.getByRole('img',{name:'Ảnh phát hiện AI',exact:true})).toBeVisible();
    await expect(page.getByText('Ổ gà', {exact:true}).first()).toBeVisible();
    await expect(page.getByTestId('video-detection-label')).toContainText('Ổ gà');
    const drawing=await video.evaluate((element:HTMLVideoElement)=>{
      const bounds=element.getBoundingClientRect();
      const scale=Math.min(bounds.width/element.videoWidth,bounds.height/element.videoHeight);
      const width=scale*element.videoWidth,height=scale*element.videoHeight;
      return {x:bounds.left+(bounds.width-width)/2+width*.2,y:bounds.top+(bounds.height-height)/2+height*.25,
        width:width*.3,height:height*.25};
    });
    const actual=(await box.boundingBox())!;
    for(const key of ['x','y','width','height'] as const) expect(Math.abs(actual[key]-drawing[key])).toBeLessThan(2);
    const next=page.getByRole('button',{name:'Lỗi sau'});
    await next.click();
    await expect(box).toBeVisible();
    await expect.poll(()=>video.evaluate((element:HTMLVideoElement)=>element.currentTime)).toBeCloseTo(.9595,4);
    await video.evaluate((element:HTMLVideoElement)=>{element.currentTime=2;});
    await expect(box).toHaveCount(0);
    await page.getByRole('button',{name:'Về khung hình lỗi'}).click();
    await expect(box).toBeVisible();
    await video.evaluate((element:HTMLVideoElement)=>element.play());
    await expect(box).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
