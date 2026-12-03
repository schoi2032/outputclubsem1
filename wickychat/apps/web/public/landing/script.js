const items = document.querySelectorAll('.reveal')

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add('in')
        io.unobserve(e.target)
      }
    }
  }, { rootMargin: '0px 0px -40px 0px' })
  items.forEach((el) => io.observe(el))
} else {
  items.forEach((el) => el.classList.add('in'))
}

const nav = document.querySelector('.nav')
const bg = document.querySelector('.hero-bg')
const onScroll = () => {
  nav.classList.toggle('solid', scrollY > 24)
  if (bg && scrollY < innerHeight * 1.2) bg.style.transform = `translateY(${scrollY * 0.25}px) scale(1.06)`
}
addEventListener('scroll', onScroll, { passive: true })
onScroll()
