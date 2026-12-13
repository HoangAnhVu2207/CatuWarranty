import {lazy,Suspense,useState,useEffect,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {session,login,logout,changeOwnPassword,type User} from './core/session';
import {ApiError,errorText} from './core/http';
import '@/styles/shadcn.css';
import '@/components/arc/foundation.css';
import '../shell.scss';
import '@/styles/typography.scss';
import {initTheme} from './core/theme';
import './live.scss';
import Workspace from './shell/Workspace/Workspace';
import {LoadingState} from './shared/ResourceState/ResourceState';
import {replaceHashIfNeeded} from './pm/pmNavigation';

import {SupervisorLogin,SupervisorPasswordChange} from './shell/SupervisorLogin/SupervisorLogin';
import {loadPreviewConfig,PreviewConfigContext,readOnlyPreview} from './core/preview';
import {useResource} from './core/resource';

const PmWorkspace = lazy(() => import('./pm/PmWorkspace'));

function signInMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.userMessage ?? 'Không thể đăng nhập lúc này. Vui lòng thử lại.';
  }
  return errorText(error);
}

function passwordChangeMessage(error: unknown) {
  if (!(error instanceof ApiError)) return errorText(error);
  if (error.code === 'auth_invalid_credentials') return 'Mật khẩu hiện tại chưa đúng. Vui lòng thử lại.';
  if (error.code === 'csrf_failed') return 'Biểu mẫu đã hết hiệu lực. Bấm Đổi mật khẩu để thử lại.';
  if (error.status === 400) return 'Mật khẩu mới cần khác mật khẩu hiện tại và đáp ứng yêu cầu bảo mật.';
  if (error.status === 401 || error.status === 409) return 'Phiên đã thay đổi. Hãy đăng xuất rồi đăng nhập lại.';
  return 'Không thể đổi mật khẩu lúc này. Vui lòng thử lại.';
}

function Supervisor(){
  const [user,setUser]=useState<User|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const preview = useResource('preview-config',loadPreviewConfig);
  function acceptUser(nextUser: User) {
    if (!nextUser.mustChangePassword) {
      replaceHashIfNeeded(nextUser.role);
    }
    setUser(nextUser);
  }
  useEffect(()=>{session().then(acceptUser).catch(e=>{if(!(e instanceof ApiError && e.status===401))setError(signInMessage(e));}).finally(()=>setLoading(false));},[]);
  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    const guardNamespace = () => {
      replaceHashIfNeeded(user.role);
    };
    window.addEventListener('popstate', guardNamespace, true);
    window.addEventListener('hashchange', guardNamespace, true);
    return () => {
      window.removeEventListener('popstate', guardNamespace, true);
      window.removeEventListener('hashchange', guardNamespace, true);
    };
  }, [user?.id, user?.role, user?.mustChangePassword]);
  async function signIn(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=new FormData(event.currentTarget);setError('');setNotice('');setSigningIn(true);
    try{acceptUser(await login(String(form.get('email')).trim(),String(form.get('password'))));}
    catch(e){setError(signInMessage(e));}finally{setSigningIn(false);}
  }
  function clearSession() {
    localStorage.removeItem('rg-last-view');
    setUser(null);
    setError('');
    setNotice('');
  }
  async function signOut() {
    setSigningOut(true);
    setError('');
    if (user?.role === 'PM') {
      // Allow React to unmount PmWorkspace and run AbortController cleanups before revoking the session.
      await new Promise(resolve => window.setTimeout(resolve, 0));
    }
    try {
      await logout();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setError(errorText(error));
        return;
      }
    } finally {
      setSigningOut(false);
    }
    clearSession();
    location.hash = '';
  }
  async function changePassword(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get('currentPassword') ?? '');
    const newPassword = String(form.get('newPassword') ?? '');
    if (newPassword !== form.get('confirmPassword')) {
      setError('Mật khẩu xác nhận chưa khớp.');
      return;
    }
    setError('');
    setChangingPassword(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      clearSession();
      setNotice('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
    } catch (error) {
      setError(passwordChangeMessage(error));
    } finally {
      setChangingPassword(false);
    }
  }
  const config = preview.data ?? readOnlyPreview;
  if(!user)return <SupervisorLogin loading={loading} signingIn={signingIn} error={error} notice={notice} onSubmit={signIn}/>;
  if(user.mustChangePassword)return <SupervisorPasswordChange loading={!preview.data && !preview.error}
    enabled={config.capabilities.changeOwnPassword === true} changing={changingPassword} signingOut={signingOut}
    error={error} onSubmit={changePassword} onSignOut={signOut}/>;
  const principalKey = `${user.id}:${user.role}`;
  if (user.role === 'PM') {
    if (signingOut) {
      return <PreviewConfigContext.Provider value={config}>
        <div className="supRouteLoading"><LoadingState label="Đang đăng xuất…"/></div>
      </PreviewConfigContext.Provider>;
    }
    return <PreviewConfigContext.Provider value={config}>
      <Suspense fallback={<div className="supRouteLoading"><LoadingState label="Đang mở không gian Quản lý dự án…"/></div>}>
        <PmWorkspace key={principalKey} userId={user.id} displayName={user.displayName} signOut={signOut} error={error}/>
      </Suspense>
    </PreviewConfigContext.Provider>;
  }
  return <PreviewConfigContext.Provider value={config}>
    <Workspace key={principalKey} userId={user.id} displayName={user.displayName} signOut={signOut} error={error}/>
  </PreviewConfigContext.Provider>;
}
document.documentElement.dataset.app = 'supervisor';
initTheme();
createRoot(document.getElementById('root')!).render(<Supervisor/>);
