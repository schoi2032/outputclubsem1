import { SiteFooter, SiteHeader } from '@/components/site-chrome'

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="q-site flex min-h-full flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
