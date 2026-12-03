type Cb = (visible: boolean) => void

const observers = new Map<string, IntersectionObserver>()
const callbacks = new WeakMap<Element, Cb>()

function observer(margin: string) {
  let io = observers.get(margin)
  if (!io) {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) callbacks.get(e.target)?.(e.isIntersecting)
      },
      { rootMargin: margin },
    )
    observers.set(margin, io)
  }
  return io
}

export function watchOnScreen(el: Element, cb: Cb, margin = '120px') {
  const io = observer(margin)
  callbacks.set(el, cb)
  io.observe(el)
  return () => {
    io.unobserve(el)
    callbacks.delete(el)
  }
}

export function pauseOffScreen(el: HTMLElement | null) {
  if (!el) return
  return watchOnScreen(el, (v) => el.classList.toggle('q-off', !v), '200px')
}
