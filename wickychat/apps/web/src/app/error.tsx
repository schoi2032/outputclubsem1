'use client'
import { faFaceFlushed } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { Button } from '@quid/ui'
import Link from 'next/link'
import { useEffect } from 'react'
import { ErrorScreen } from '@/components/error-screen'

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="h-dvh">
      <ErrorScreen
        emoji={<FontAwesomeIcon icon={faFaceFlushed} />}
        title="Oops, something broke"
        description="That’s on us, not you. Give it another try, and if it keeps happening, let us know."
        onRetry={retry}
        action={
          <Button asChild variant="ghost">
            <Link href="/">Take me home</Link>
          </Button>
        }
      />
    </main>
  )
}
