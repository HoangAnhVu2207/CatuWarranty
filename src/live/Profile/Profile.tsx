import {useEffect, useState, type FormEvent} from 'react';
import {Building2, CheckCircle2, AlertCircle, KeyRound, Mail, Phone, Save, UserCircle} from 'lucide-react';
import {useResource} from '../core/resource';
import {errorText} from '../core/http';
import {changeOwnPassword} from '../core/session';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {roleLabel} from '../core/labels';
import {loadProfile, savePhoneNumber, saveProfile} from './profile.api';
import './Profile.scss';

type Notice = {kind: 'ok' | 'err'; text: string} | null;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'GS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function Profile({userId, displayName, role = 'SUPERVISOR'}: {userId?: string; displayName: string; role?: string}) {
  const state = useResource('me/profile', loadProfile);
  const [name, setName] = useState(displayName);
  const [title, setTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);
  const [profileNotice, setProfileNotice] = useState<Notice>(null);
  const [phoneNotice, setPhoneNotice] = useState<Notice>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState<Notice>(null);

  useEffect(() => {
    if (!state.data) return;
    setName(state.data.profile.displayName ?? state.data.profile.fullName ?? displayName);
    setTitle(state.data.profile.title ?? '');
    setPhone(state.data.phone.phoneNumber ?? '');
  }, [state.data, displayName]);

  async function onSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      await saveProfile({displayName: name.trim(), ...(title.trim() ? {title: title.trim()} : {})}, state.data?.profile.version);
      state.retry();
      setProfileNotice({kind: 'ok', text: 'Đã lưu thông tin hồ sơ cá nhân.'});
    } catch (err) {
      setProfileNotice({kind: 'err', text: errorText(err)});
    } finally {
      setSavingProfile(false);
    }
  }

  async function onSavePhone(e: FormEvent) {
    e.preventDefault();
    setSavingPhone(true);
    setPhoneNotice(null);
    try {
      await savePhoneNumber(phone.trim(), state.data?.phone.version);
      state.retry();
      setPhoneNotice({kind: 'ok', text: 'Đã cập nhật số điện thoại liên hệ.'});
    } catch (err) {
      setPhoneNotice({kind: 'err', text: errorText(err)});
    } finally {
      setSavingPhone(false);
    }
  }

  async function onChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPwNotice({kind: 'err', text: 'Mật khẩu xác nhận chưa khớp.'});
      return;
    }
    setPwBusy(true);
    setPwNotice(null);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwNotice({kind: 'ok', text: 'Đã đổi mật khẩu thành công.'});
    } catch (err) {
      setPwNotice({kind: 'err', text: errorText(err)});
    } finally {
      setPwBusy(false);
    }
  }

  const effectiveRole = state.data?.profile.role || role;
  const effectiveName = name.trim() || displayName || roleLabel(effectiveRole);

  return <section className="stack supProfile">
    <PageHeader
      title="Hồ sơ cá nhân"
      subtitle={`Quản lý thông tin hiển thị, số điện thoại liên hệ và bảo mật tài khoản ${roleLabel(effectiveRole)}.`}
    />
    <ResourceState state={state} loading="Đang tải hồ sơ cá nhân…"/>

    {state.data && <>
      <article className="panel supProfileHero">
        <div className="supProfileAvatar" aria-hidden="true">{initials(effectiveName)}</div>
        <div className="supProfileHeroBody">
          <div className="supProfileHeroTop">
            <h2>{effectiveName}</h2>
            <StatusPill tone="ok">{roleLabel(effectiveRole)}</StatusPill>
          </div>
          <div className="supProfileHeroMeta">
            {(state.data.profile.id || state.data.profile.userId || userId) && (
              <span>Mã tài khoản <ShortId value={(state.data.profile.id || state.data.profile.userId || userId)!} label="mã tài khoản" compact/></span>
            )}
            {state.data.profile.email && <span><Mail size={14} aria-hidden="true"/>{state.data.profile.email}</span>}
            {state.data.profile.organizationName && <span><Building2 size={14} aria-hidden="true"/>{state.data.profile.organizationName}</span>}
            {phone.trim() && <span><Phone size={14} aria-hidden="true"/>{phone.trim()}</span>}
          </div>
        </div>
      </article>

      <div className="supProfileGrid">
        <form className="panel supProfileCard" onSubmit={e => void onSaveProfile(e)}>
          <header className="supProfileCardHead">
            <div>
              <h2><UserCircle size={18} aria-hidden="true"/>Thông tin tài khoản</h2>
              <p className="supProfileSub">Hiển thị trên nhật ký nghiệm thu và báo cáo xuất PDF.</p>
            </div>
          </header>
          <label>Tên hiển thị
            <input value={name} onChange={e => setName(e.target.value)} required maxLength={160}/>
          </label>
          <label>Chức danh (tuỳ chọn)
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} placeholder="Ví dụ: Kỹ sư Giám sát trưởng"/>
          </label>
          {profileNotice && <p role={profileNotice.kind === 'err' ? 'alert' : 'status'} className={`supProfileNotice is-${profileNotice.kind}`}>
            {profileNotice.kind === 'ok' ? <CheckCircle2 size={15} aria-hidden="true"/> : <AlertCircle size={15} aria-hidden="true"/>}
            <span>{profileNotice.text}</span>
          </p>}
          <div className="actions">
            <button type="submit" className="primary" disabled={savingProfile || !name.trim()}>
              <Save size={15} aria-hidden="true"/>{savingProfile ? 'Đang lưu…' : 'Lưu hồ sơ'}
            </button>
          </div>
        </form>

        <div className="stack">
          <form className="panel supProfileCard" onSubmit={e => void onSavePhone(e)}>
            <header className="supProfileCardHead">
              <div>
                <h2><Phone size={18} aria-hidden="true"/>Số điện thoại liên hệ</h2>
                <p className="supProfileSub">Dùng để điều phối nhanh khi có sự cố cấp bách ngoài hiện trường.</p>
              </div>
            </header>
            <label>Số điện thoại
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Ví dụ: 0912345678" maxLength={32}/>
            </label>
            {phoneNotice && <p role={phoneNotice.kind === 'err' ? 'alert' : 'status'} className={`supProfileNotice is-${phoneNotice.kind}`}>
              {phoneNotice.kind === 'ok' ? <CheckCircle2 size={15} aria-hidden="true"/> : <AlertCircle size={15} aria-hidden="true"/>}
              <span>{phoneNotice.text}</span>
            </p>}
            <div className="actions">
              <button type="submit" className="secondary" disabled={savingPhone}>
                <Save size={15} aria-hidden="true"/>{savingPhone ? 'Đang cập nhật…' : 'Cập nhật SĐT'}
              </button>
            </div>
          </form>

          <form className="panel supProfileCard" onSubmit={e => void onChangePassword(e)}>
            <header className="supProfileCardHead">
              <div>
                <h2><KeyRound size={18} aria-hidden="true"/>Bảo mật & Đổi mật khẩu</h2>
                <p className="supProfileSub">Nên dùng mật khẩu mạnh có tối thiểu 8 ký tự.</p>
              </div>
            </header>
            <label>Mật khẩu hiện tại
              <input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" required/>
            </label>
            <label>Mật khẩu mới
              <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" required/>
            </label>
            <label>Xác nhận mật khẩu mới
              <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" required/>
            </label>
            {pwNotice && <p role={pwNotice.kind === 'err' ? 'alert' : 'status'} className={`supProfileNotice is-${pwNotice.kind}`}>
              {pwNotice.kind === 'ok' ? <CheckCircle2 size={15} aria-hidden="true"/> : <AlertCircle size={15} aria-hidden="true"/>}
              <span>{pwNotice.text}</span>
            </p>}
            <div className="actions">
              <button type="submit" className="secondary" disabled={pwBusy || !currentPassword || !newPassword || !confirmPassword}>
                <KeyRound size={15} aria-hidden="true"/>{pwBusy ? 'Đang đổi…' : 'Đổi mật khẩu'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>}
  </section>;
}
