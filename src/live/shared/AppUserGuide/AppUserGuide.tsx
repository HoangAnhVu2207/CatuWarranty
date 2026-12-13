import {useState} from 'react';
import {
  ArrowRight, BrainCircuit, CheckCircle2, Compass, HelpCircle, Lock, ShieldAlert, Workflow,
} from 'lucide-react';
import {Drawer, DrawerContent, DrawerTrigger} from '@/components/arc/drawer/drawer';
import {Button} from '@/components/arc/button/button';
import {TabBar} from '../TabBar/TabBar';
import {workspaceHref} from '../../core/navigation';
import './AppUserGuide.scss';

type GuideTab = 'workflow' | 'map180' | 'locks' | 'groups';

export function AppUserGuideButton({project}: {project: string}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<GuideTab>('workflow');

  const go = (route: string) => {
    if (!project) return;
    location.hash = workspaceHref(project, route);
    setOpen(false);
  };

  return <Drawer open={open} onOpenChange={setOpen}>
    <DrawerTrigger asChild>
      <Button type="button" variant="secondary" size="sm" className="supGuideTrigger"
        aria-label="Hướng dẫn sử dụng ứng dụng" title="Hướng dẫn sử dụng ứng dụng">
        <HelpCircle size={16} aria-hidden="true"/>
        <span className="supGuideTriggerLabel">Hướng dẫn</span>
      </Button>
    </DrawerTrigger>
    <DrawerContent
      side="right"
      title="Hướng dẫn sử dụng RoadGuard Web Supervisor"
      description="Quy trình chuẩn cho Giám sát viên, Bản đồ 180° từ ảnh AI cắt và cách tháo gỡ trạng thái khóa."
      className="appGuideDrawerContent"
    >
      <div className="appGuideShell">
        <TabBar<GuideTab>
          ariaLabel="Chuyên mục hướng dẫn"
          active={tab}
          onChange={setTab}
          items={[
            {id: 'workflow', label: 'Quy trình A–Z', icon: <Workflow size={14} aria-hidden="true"/>},
            {id: 'map180', label: 'Bản đồ 180° AI', icon: <Compass size={14} aria-hidden="true"/>},
            {id: 'locks', label: 'Tháo gỡ mục bị khóa', icon: <Lock size={14} aria-hidden="true"/>},
            {id: 'groups', label: '5 nhóm chức năng', icon: <BrainCircuit size={14} aria-hidden="true"/>},
          ]}
        />

        <div className="appGuideBody">
          {tab === 'workflow' && <ol className="guideSteps">
            <li>
              <strong>1. Chọn dự án &amp; kiểm tra kỳ bảo hành</strong>
              <p>Dùng thẻ <b>Chọn dự án</b> ở góc trên trái để xem nhanh mã dự án, địa bàn và ngày hết hạn bảo hành. Có thể tạo dự án mới bằng PDF bàn giao trong <b>Dự án &amp; Vòng đời</b>.</p>
              {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('project')}>Mở Dự án &amp; Vòng đời <ArrowRight size={14}/></Button>}
            </li>
            <li>
              <strong>2. Vào Trung tâm Nghiệm thu mỗi đầu ca</strong>
              <p>Mọi hồ sơ PM trình duyệt đều tập trung tại 5 tab có số đếm: <b>Tim tuyến</b>, <b>Phương án sửa chữa</b>, <b>Nghiệm thu sửa chữa</b>, <b>Thi công &amp; Đóng dự án</b> và <b>Chuyển giao nghĩa vụ</b>.</p>
              {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('approvals')}>Mở Trung tâm Nghiệm thu <ArrowRight size={14}/></Button>}
            </li>
            <li>
              <strong>3. Xử lý cấp bách, phản ánh &amp; đồng bộ ngoại tuyến</strong>
              <p>Kiểm tra hạng mục <b>Sửa chữa cấp bách</b>, nghĩa vụ an toàn tạm thời, yêu cầu <b>Chờ tiếp nhận</b> và nghĩa vụ <b>Quá hạn</b> tại <b>Xử lý cấp bách &amp; An toàn</b>. Phân loại phản ánh mới tại <b>Tiếp nhận phản ánh</b> và cấp/thu hồi quyền bàn giao tại <b>Điều phối ngoại tuyến</b>.</p>
              <div className="guideBtnRow">
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('urgent')}>Xử lý cấp bách <ArrowRight size={14}/></Button>}
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('cases')}>Tiếp nhận phản ánh <ArrowRight size={14}/></Button>}
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('offline')}>Điều phối ngoại tuyến <ArrowRight size={14}/></Button>}
              </div>
            </li>
            <li>
              <strong>4. Rà soát Video AI &amp; kiểm định Models AI</strong>
              <p>Mở nhóm <b>Trí tuệ nhân tạo (AI)</b>: xem video bay &amp; lỗi sắp theo thời gian tại <b>Phân tích &amp; Video AI</b>; kiểm tra sai số thật <b>MAE / RMSE / Bias</b> tại <b>Kiểm tra Models AI</b>.</p>
              <div className="guideBtnRow">
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('ai')}>Phân tích &amp; Video AI <ArrowRight size={14}/></Button>}
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('ai-models')}>Kiểm tra Models AI <ArrowRight size={14}/></Button>}
              </div>
            </li>
            <li>
              <strong>5. Xuất báo cáo, kiểm toán &amp; phong tỏa pháp lý</strong>
              <p>Xuất hồ sơ PDF tại <b>Báo cáo &amp; Xuất hồ sơ</b>, tra cứu mọi biến động tại <b>Nhật ký hoạt động</b>, và thiết lập/gỡ lệnh giữ hồ sơ tại <b>Quản trị &amp; Phong tỏa</b>.</p>
              <div className="guideBtnRow">
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('activity')}>Nhật ký hoạt động <ArrowRight size={14}/></Button>}
                {project && <Button type="button" variant="secondary" size="sm" onClick={() => go('system')}>Quản trị &amp; Phong tỏa <ArrowRight size={14}/></Button>}
              </div>
            </li>
          </ol>}

          {tab === 'map180' && <div className="guideCards">
            <article className="guideCard">
              <h3><Compass size={16} aria-hidden="true"/>Cách mở View 180° bề mặt đường từ ảnh AI cắt</h3>
              <p>Trên mọi màn hình có bản đồ MapLibre (<b>Tuyến &amp; Bản đồ 180°</b>, <b>Phân tích &amp; Video AI</b>, <b>Báo cáo</b>, <b>Phản ánh</b>), bấm trực tiếp vào tim tuyến, điểm ảnh AI trên tuyến hoặc nút <b>Bề mặt đường 180°</b> ở góc trên phải bản đồ.</p>
            </article>
            <article className="guideCard">
              <h3><CheckCircle2 size={16} aria-hidden="true"/>Thao tác xem bề mặt 180°</h3>
              <ul>
                <li><b>Góc lia 180° (−90° → +90°):</b> Kéo thanh góc quan sát hoặc rê ảnh để lia mặt đường trong nửa cung phía trước, kết hợp phóng to (1× – 3×) soi rõ vết nứt/ổ gà.</li>
                <li><b>Thanh lướt dọc tuyến:</b> Dùng nút Trước/Sau, kéo thanh trượt hoặc bấm thumbnail để di chuyển dọc theo các ảnh AI cắt theo thứ tự thời gian/tọa độ GPS.</li>
                <li><b>Khung khoanh AI &amp; đồng bộ bản đồ:</b> Bật/tắt khung bounding box AI trên ảnh; mũi tên nón 180° trên bản đồ MapLibre tự xoay theo ảnh đang xem.</li>
                <li><b>Khi đoạn đường chưa có ảnh AI cắt:</b> Hệ thống báo rõ trạng thái và cho bấm chuyển nhanh sang video khảo sát gốc của chuyến bay.</li>
              </ul>
            </article>
          </div>}

          {tab === 'locks' && <div className="guideCards">
            <article className="guideCard isWarn">
              <h3><ShieldAlert size={16} aria-hidden="true"/>Nút "Đóng vận hành dự án" bị khóa</h3>
              <p><b>Lý do:</b> BE kiểm tra dự án chưa xác nhận hoàn thành thi công, chưa ghi thời hạn bảo hành hoặc còn nghĩa vụ/hạng mục sửa chữa mở.</p>
              <p><b>Cách giải quyết:</b> Kiểm tra danh sách <b>Checklist điều kiện đóng dự án</b> ngay phía trên nút, xử lý hết các hạng mục còn mở trong <b>Trung tâm Nghiệm thu</b> và <b>Xử lý cấp bách</b> rồi tải lại vòng đời.</p>
            </article>
            <article className="guideCard isWarn">
              <h3><ShieldAlert size={16} aria-hidden="true"/>Nút "Duyệt phương án" hoặc "Xác nhận hoàn tất" bị khóa</h3>
              <p><b>Lý do:</b> Hạng mục chưa ở đúng trạng thái BE quy định (<code>AwaitingApproval</code> cho duyệt phương án; <code>Reviewed</code> cho xác nhận hoàn tất Normal), hoặc thuộc luồng <b>Fast Track</b> (BE quy định PM là người xác nhận hoàn tất Fast Track).</p>
              <p><b>Cách giải quyết:</b> Chờ PM trình phương án / rà soát bằng chứng ảnh Trước–Sau của Crew. Nếu hồ sơ vừa đổi phiên bản (lỗi <code>412</code>), bấm <b>Tải lại phiên bản mới</b> rồi xác nhận lại.</p>
            </article>
            <article className="guideCard isWarn">
              <h3><ShieldAlert size={16} aria-hidden="true"/>"Tạo lượt kiểm tra Model" hoặc "Nhãn huấn luyện (/labels)" bị khóa</h3>
              <p><b>Lý do:</b> BE phân quyền tạo lượt đánh giá model mới (<code>POST /validation-runs</code>) và quản lý nhãn (<code>/labels</code>) cho vai trò <b>Project Manager</b>. Supervisor có quyền giám sát toàn bộ chỉ số thật <b>MAE / RMSE / Bias</b> và lượt phân tích.</p>
              <p><b>Cách giải quyết:</b> Yêu cầu PM khởi tạo lượt kiểm định model trên ứng dụng PM; kết quả thật sẽ tự cập nhật ngay tại màn <b>Kiểm tra Models AI</b>.</p>
            </article>
            <article className="guideCard isWarn">
              <h3><ShieldAlert size={16} aria-hidden="true"/>Thao tác ghi báo "Môi trường chỉ đọc"</h3>
              <p><b>Lý do:</b> Phiên preview đang chạy với cờ <code>--read-only</code>.</p>
              <p><b>Cách giải quyết:</b> Chạy lại preview không gắn cờ <code>--read-only</code> (Docker <code>:4177</code> hoặc Ubuntu <code>:4178</code>/<code>:8743</code> đều mở sẵn 20 nhóm quyền ghi).</p>
            </article>
          </div>}

          {tab === 'groups' && <div className="guideGroups">
            <div><h4>1. Điều hành &amp; Phê duyệt</h4><p>Trung tâm Nghiệm thu (5 tab), Xử lý cấp bách &amp; An toàn (4 tab), Lịch khảo sát, Tiếp nhận phản ánh (2 tab).</p></div>
            <div><h4>2. Bản đồ &amp; Hiện trường</h4><p>Tuyến &amp; Bản đồ 180° (+ Phạm vi tuyến), Nhiệm vụ khảo sát, Sửa chữa &amp; Bàn giao.</p></div>
            <div><h4>3. Trí tuệ nhân tạo (AI)</h4><p>Tách riêng gồm đúng 2 mục không chồng chéo: <b>Phân tích &amp; Video AI</b> (chuyến bay → video lỗi) và <b>Kiểm tra Models AI</b> (chỉ số MAE/RMSE/Bias thật).</p></div>
            <div><h4>4. Dự án &amp; Nguồn lực</h4><p>Dự án &amp; Vòng đời, Điều phối ngoại tuyến (3 tab), Nhân sự, Thiết bị bay (Drone).</p></div>
            <div><h4>5. Báo cáo &amp; Kiểm toán</h4><p>Báo cáo &amp; Xuất hồ sơ, Nhật ký hoạt động, Quản trị &amp; Phong tỏa (3 tab cấp 1).</p></div>
          </div>}
        </div>
      </div>
    </DrawerContent>
  </Drawer>;
}
