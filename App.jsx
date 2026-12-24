import { HashRouter, Routes, Route, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import { BottomNav, Sidebar } from './components/Nav'
import SyncStatus from './components/SyncStatus'
import { auth } from './lib/auth'
import RequireOwner from './components/RequireOwner'
import { recordMerchantSignIn } from './hooks/merchantDirectory'
import Dashboard from './pages/Dashboard'
import Debts from './pages/Debts'
import CustomerAccount from './pages/CustomerAccount'
import Catalog from './pages/Catalog'
import Leads from './pages/Leads'
import Campaigns from './pages/Campaigns'
import WhatsAppAI from './pages/WhatsAppAI'
import SettingsPage from './pages/Settings'
import PublicCatalog from './pages/PublicCatalog'
import PublicLead from './pages/PublicLead'
import PublicCampaign from './pages/PublicCampaign'
import PublicPay from './pages/PublicPay'
import MerchantPreview from './pages/MerchantPreview'

function ScrollReset({ scrollRef }) {
  const { pathname } = useLocation()
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0 }, [pathname])
  return null
}

function AppShell() {
  const { pathname } = useLocation()
  const scrollRef = useRef(null)
  const isPublic = pathname.startsWith('/shop') || pathname.startsWith('/apply') || pathname.startsWith('/play') || pathname.startsWith('/pay')

  if (isPublic) {
    return (
      <div className="h-full overflow-y-auto bg-[rgb(8,24,22)]">
        <Routes>
          <Route path="/shop/:merchantId" element={<PublicCatalog />} />
          <Route path="/apply/:merchantId" element={<PublicLead />} />
          <Route path="/play/:id" element={<PublicCampaign />} />
          <Route path="/pay/:id" element={<PublicPay />} />
        </Routes>
      </div>
    )
  }

  return (
    <div className="h-full flex bg-[rgb(8,24,22)]">
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <main ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-24 md:pb-8 pt-[env(safe-area-inset-top,0px)]">
          <ScrollReset scrollRef={scrollRef} />
          <Routes>
            <Route path="/" element={<RequireOwner><Dashboard /></RequireOwner>} />
            <Route path="/debts" element={<RequireOwner><Debts /></RequireOwner>} />
            <Route path="/debts/:id" element={<RequireOwner><CustomerAccount /></RequireOwner>} />
            <Route path="/catalog" element={<RequireOwner><Catalog /></RequireOwner>} />
            <Route path="/leads" element={<RequireOwner><Leads /></RequireOwner>} />
            <Route path="/campaigns" element={<RequireOwner><Campaigns /></RequireOwner>} />
            <Route path="/whatsapp-ai" element={<RequireOwner><WhatsAppAI /></RequireOwner>} />
            <Route path="/settings" element={<RequireOwner><SettingsPage /></RequireOwner>} />
            <Route path="/preview" element={<MerchantPreview />} />
          </Routes>
        </main>
      </div>
      <BottomNav />
      <SyncStatus />
    </div>
  )
}

export default function App() {
  useEffect(() => {
    document.documentElement.dir = 'rtl'
    document.documentElement.lang = 'ar'
  }, [])

  // عزل التجار: النسخة المحلية المخزّنة للقراءة تُمسح عند تغيير الحساب، فلا تظهر
  // بيانات تاجر لتاجر آخر على نفس الجهاز (طابور المزامنة معزول أصلاً بمعرّف المستخدم).
  useEffect(() => auth.onAuthChange(() => {
    try { window.localStorage.removeItem('__whacka_offline_readcache_v1') } catch { /* تجاهل */ }
  }), [])

  // تسجيل حضور التاجر (الاسم والبريد وآخر ظهور) ليظهر في لوحة تحكم المالك.
  useEffect(() => auth.onAuthChange((user) => { if (user) recordMerchantSignIn(user) }), [])

  return (
    <HashRouter>
      <AppShell />
    </HashRouter>
  )
}
