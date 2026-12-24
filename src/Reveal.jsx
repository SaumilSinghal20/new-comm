import { useEffect, useRef, useState } from 'react'

/* Gentle fade/rise when scrolled into view. Static if the user
   prefers reduced motion or IntersectionObserver is unavailable. */
export default function Reveal({ as: Tag = 'div', className = '', children, ...rest }) {
  const ref = useRef(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
        !('IntersectionObserver' in window)) { setShown(true); return }
    const io = new IntersectionObserver(
      (entries) => entries.forEach(e => { if (e.isIntersecting) { setShown(true); io.disconnect() } }),
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <Tag ref={ref} className={`reveal ${shown ? 'reveal-in' : ''} ${className}`} {...rest}>{children}</Tag>
}

/* Photo in a hairline frame; slow zoom on hover/focus, optional
   mouse parallax-lite (a few px, transform only). */
export function Photo({ src, alt, className = '', caption, parallax = false, eager = false }) {
  const ref = useRef(null)
  function onMove(e) {
    if (!parallax || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const r = ref.current.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width - 0.5) * 10
    const y = ((e.clientY - r.top) / r.height - 0.5) * 8
    ref.current.style.setProperty('--px', `${x.toFixed(1)}px`)
    ref.current.style.setProperty('--py', `${y.toFixed(1)}px`)
  }
  function onLeave() {
    ref.current?.style.setProperty('--px', '0px')
    ref.current?.style.setProperty('--py', '0px')
  }
  return (
    <figure ref={ref} className={`photo-frame ${className}`}
      onMouseMove={onMove} onMouseLeave={onLeave}>
      <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}
