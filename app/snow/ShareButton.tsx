'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Share2, X } from 'lucide-react'

/** Opens the phone's share sheet with the picture and a short message; elsewhere, copy and download. */
export default function ShareButton({ title, text, path, image }: { title: string; text: string; path: string; image: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const picture = useRef<File | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const name = `snow-${image.match(/([a-z-]+)\.png/)?.[1] ?? 'forecast'}.png`

  // Fetched ahead of time: iPhones only open the share sheet straight from a tap.
  useEffect(() => {
    let live = true
    fetch(image)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b) => {
        if (live) picture.current = new File([b], name, { type: 'image/png' })
      })
      .catch((err) => console.warn('No share picture:', err))
    return () => {
      live = false
    }
  }, [image, name])

  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])

  const link = () => `${location.origin}${path}`
  const message = () => `${text}\n${link()}`

  const share = async () => {
    // A phone or tablet; computers have a share sheet too, but few people use it.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      const files = picture.current ? [picture.current] : []
      try {
        if (files.length && navigator.canShare?.({ files })) await navigator.share({ files, text: message() })
        else await navigator.share({ title, text, url: link() })
        return
      } catch (err) {
        if ((err as Error).name === 'AbortError') return // closed the sheet
      }
    }
    setCopied(null)
    setOpen(true)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message())
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  return (
    <>
      <button type="button" className="sn-share" onClick={share}>
        <Share2 size={18} aria-hidden="true" /> Share
      </button>
      {open && (
        <dialog ref={dialog} className="sn-sheet" aria-label="Share" onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt="Picture of the forecast" width={1080} height={1350} />
            <div className="sn-sheet-side">
              <button type="button" className="sn-close" aria-label="Close" onClick={() => setOpen(false)}>
                <X size={22} />
              </button>
              <p>{text}</p>
              <button type="button" className="sn-share" onClick={copy}>
                {copied === 'yes' ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />} {copied === 'yes' ? 'Copied' : 'Copy text and link'}
              </button>
              {copied === 'no' && <p>Your browser blocked copying. Select the text above instead.</p>}
              <a className="sn-share" href={image} download={name}>
                <Download size={18} aria-hidden="true" /> Download picture
              </a>
            </div>
          </div>
        </dialog>
      )}
    </>
  )
}
