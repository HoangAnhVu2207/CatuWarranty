import {useEffect, useRef, useState, type FormEventHandler, type ReactNode} from 'react';
import {useGSAP} from '@gsap/react';
import {gsap} from 'gsap';
import {ArrowLeft, ArrowRight, KeyRound, Route} from 'lucide-react';
import {Input} from '@/components/arc/input/input';
import {PasswordField} from '@/components/arc/password-field/password-field';
import {Button} from '@/components/arc/button/button';
import {Alert} from '@/components/arc/alert/alert';
import {RoadPhoto} from '../../../components/RoadPhoto/RoadPhoto';
import {requestPasswordRecovery} from '../../core/session';
import {errorText} from '../../core/http';
import styles from './SupervisorLogin.module.scss';

gsap.registerPlugin(useGSAP);

function AccessScene({children}: {children: ReactNode}) {
  const scene = useRef<HTMLElement>(null);
  const photo = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const motion = gsap.matchMedia();
    motion.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
      gsap.from(photo.current, {scale: 1.015, duration: .26, ease: 'power2.out', clearProps: 'transform'});
    });
    return () => motion.revert();
  }, {scope: scene});

  return <main className={styles.scene} ref={scene}>
    <section className={styles.panel} aria-labelledby="signin-title">
      <div className={'wrap ' + styles.layout}>
        <div className={styles.access}>
          <div className={styles.brand}><span><Route size={21} aria-hidden="true"/></span>RoadGuard</div>
          {children}
        </div>
        <div className={styles.visual}>
          <div className={styles.photo} ref={photo}>
            <RoadPhoto image="/media/survey-hero.webp" compactImage="/media/survey-hero-compact.webp"
              alt="" width={1440} height={880} priority/>
          </div>
        </div>
      </div>
    </section>
  </main>;
}

function AccessError({error}: {error: string}) {
  if (!error) return null;
  return <Alert tone="danger" title="Không thể tiếp tục" role="alert">{error}</Alert>;
}

type LoginProps = {
  loading: boolean;
  signingIn: boolean;
  error: string;
  notice: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
};

const viPasswordMessages = {showPassword: 'Hiện mật khẩu', hidePassword: 'Ẩn mật khẩu'};

export function SupervisorLogin({loading, signingIn, error, notice, onSubmit}: LoginProps) {
  const [clientError, setClientError] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryDone, setRecoveryDone] = useState('');
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!notice) return;
    const target = status.current?.closest<HTMLElement>('[role="status"]') ?? status.current;
    target?.focus();
  }, [notice]);

  const handleSubmit: FormEventHandler<HTMLFormElement> = event => {
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email') ?? '').trim();
    const password = String(new FormData(form).get('password') ?? '');
    if (!email) { event.preventDefault(); setClientError('Vui lòng nhập email tài khoản.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { event.preventDefault(); setClientError('Định dạng email chưa hợp lệ.'); return; }
    if (!password) { event.preventDefault(); setClientError('Vui lòng nhập mật khẩu.'); return; }
    setClientError('');
    onSubmit(event);
  };

  const handleRecovery: FormEventHandler<HTMLFormElement> = async event => {
    event.preventDefault();
    const email = recoveryEmail.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setClientError('Vui lòng nhập email hợp lệ để gửi yêu cầu khôi phục mật khẩu.');
      return;
    }
    setClientError('');
    setRecoveryDone('');
    setRecoveryBusy(true);
    try {
      await requestPasswordRecovery(email);
      setRecoveryDone('Đã gửi yêu cầu khôi phục mật khẩu. Quản trị viên hoặc hệ thống sẽ hướng dẫn đặt lại qua email của bạn.');
    } catch (e) {
      setClientError(errorText(e));
    } finally {
      setRecoveryBusy(false);
    }
  };

  if (recoveryMode) {
    return <AccessScene>
      <form className={styles.form} onSubmit={e => void handleRecovery(e)} noValidate aria-labelledby="signin-title" aria-busy={recoveryBusy}>
        <div className={styles.formHeading}>
          <h1 id="signin-title">Khôi phục mật khẩu</h1>
          <p className={styles.description}>Nhập email tài khoản để gửi yêu cầu cấp lại mật khẩu.</p>
        </div>
        {recoveryDone && <Alert tone="success" title="Đã ghi nhận yêu cầu">{recoveryDone}</Alert>}
        <Input
          id="sup-recovery-email"
          name="recoveryEmail"
          type="email"
          label="Email tài khoản"
          autoComplete="username"
          placeholder="ten@roadguard.vn"
          value={recoveryEmail}
          onChange={e => setRecoveryEmail(e.target.value)}
          required
        />
        <div className={styles.errorSlot}><AccessError error={clientError}/></div>
        <Button type="submit" variant="primary" size="lg" loading={recoveryBusy} disabled={recoveryBusy} className={styles.submit}>
          <KeyRound size={16} aria-hidden="true"/>{recoveryBusy ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu khôi phục'}
        </Button>
        <Button type="button" variant="ghost" disabled={recoveryBusy} onClick={() => { setRecoveryMode(false); setClientError(''); setRecoveryDone(''); }}>
          <ArrowLeft size={16} aria-hidden="true"/>Quay lại đăng nhập
        </Button>
      </form>
    </AccessScene>;
  }

  return <AccessScene>
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-labelledby="signin-title" aria-busy={signingIn}>
      <div className={styles.formHeading}>
        <h1 id="signin-title">Đăng nhập</h1>
        <p className={styles.description}>Cổng Giám sát &amp; Quản lý dự án RoadGuard.</p>
      </div>
      {notice && <Alert tone="success" title="Thông báo" tabIndex={-1}><span ref={status}>{notice}</span></Alert>}
      <Input
        id="sup-email"
        name="email"
        type="email"
        label="Email"
        autoComplete="username"
        placeholder="ten@roadguard.vn"
        required
      />
      <PasswordField
        id="sup-password"
        name="password"
        label="Mật khẩu"
        autoComplete="current-password"
        messages={viPasswordMessages}
        required
      />
      <div className={styles.errorSlot}><AccessError error={clientError || error}/></div>
      {loading && <p className={styles.loading} role="status">Đang kiểm tra phiên làm việc…</p>}
      <Button type="submit" variant="primary" size="lg" loading={signingIn} disabled={loading || signingIn} className={styles.submit}>
        {signingIn ? 'Đang đăng nhập…' : 'Đăng nhập'}<ArrowRight size={17} aria-hidden="true"/>
      </Button>
      <Button type="button" variant="ghost" disabled={loading || signingIn} onClick={() => { setRecoveryMode(true); setClientError(''); }}>
        Quên mật khẩu?
      </Button>
    </form>
  </AccessScene>;
}

type PasswordChangeProps = {
  loading: boolean;
  enabled: boolean;
  changing: boolean;
  signingOut: boolean;
  error: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onSignOut: () => void;
};

export function SupervisorPasswordChange({loading, enabled, changing, signingOut, error, onSubmit, onSignOut}: PasswordChangeProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const busy = changing || signingOut;

  return <AccessScene>
    <div className={styles.form}>
      <div className={styles.formHeading}>
        <h1 id="signin-title" ref={title} tabIndex={-1}>Đổi mật khẩu bắt buộc</h1>
        {enabled && <p className={styles.description}>Đặt mật khẩu mới để tiếp tục sử dụng RoadGuard.</p>}
      </div>
      {loading && <p className={styles.loading} role="status">Đang kiểm tra quyền đổi mật khẩu…</p>}
      {!loading && !enabled && <p className={styles.description}>Môi trường này chưa hỗ trợ đổi mật khẩu. Hãy liên hệ quản trị viên để được hỗ trợ.</p>}
      {enabled && <form className={styles.form} onSubmit={onSubmit} aria-labelledby="signin-title" aria-busy={busy}>
        <PasswordField id="sup-current-password" name="currentPassword" label="Mật khẩu hiện tại"
          autoComplete="current-password" maxLength={1024} messages={viPasswordMessages} required/>
        <PasswordField id="sup-new-password" name="newPassword" label="Mật khẩu mới"
          autoComplete="new-password" maxLength={1024} messages={viPasswordMessages} required/>
        <PasswordField id="sup-confirm-password" name="confirmPassword" label="Xác nhận mật khẩu mới"
          autoComplete="new-password" maxLength={1024} messages={viPasswordMessages} required/>
        <AccessError error={error}/>
        <Button type="submit" variant="primary" size="lg" loading={changing} disabled={busy} className={styles.submit}>
          {changing ? 'Đang đổi mật khẩu…' : 'Đổi mật khẩu'}<ArrowRight size={17} aria-hidden="true"/>
        </Button>
      </form>}
      {!enabled && <AccessError error={error}/>}
      <Button type="button" variant="ghost" disabled={busy} onClick={onSignOut}>
        {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
      </Button>
    </div>
  </AccessScene>;
}
