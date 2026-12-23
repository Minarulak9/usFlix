import { useEffect, useRef, useState } from 'react'
import { EnvelopeSimple, Gift as GiftIcon, Heart, Image as Picture, X } from '@phosphor-icons/react'
import type { Gift, Kind } from '../shared/room'

const SHOWER_MS = 7000
export const giftNames: Record<Kind, string> = {
  hearts: 'Heart shower',
  letter: 'Love letter',
  photo: 'Photo',
}
const icons = { hearts: Heart, letter: EnvelopeSimple, photo: Picture }
export function KindIcon({ kind }: { kind: Kind }) {
  const Icon = icons[kind]
  return <Icon weight="fill" />
}
const photoUrl = (id: string) => '/api/photos/' + id

export function GiftDialog({ gift, close }: { gift: Gift; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => box.current?.showModal(), [])
  return (
    <dialog ref={box} className="giftDialog" onCancel={close} aria-label={giftNames[gift.kind]}>
      <button aria-label="Close" onClick={close}>
        <X />
      </button>
      {gift.photo && <img src={photoUrl(gift.photo)} alt={gift.text || 'Shared photo'} />}
      {gift.text && <p>{gift.text}</p>}
    </dialog>
  )
}
// The guest's reveal and the host's preview are the same component.
export function Reveal({
  gift,
  close,
  reading,
}: {
  gift: Gift
  close: () => void
  reading?: () => void
}) {
  const [opened, open] = useState(false)
  useEffect(() => {
    if (gift.kind !== 'hearts') return
    const timer = setTimeout(close, SHOWER_MS)
    return () => clearTimeout(timer)
  }, [])
  const dismiss = (
    <button className="dismiss" aria-label="Dismiss surprise" onClick={close}>
      <X weight="bold" />
    </button>
  )
  if (opened) return <GiftDialog gift={gift} close={close} />
  if (gift.kind === 'hearts')
    return (
      <div className="reveal">
        <div className="shower" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              style={{
                [i % 2 ? 'left' : 'right']: 1 + ((i * 7) % 17) + '%',
                top: 8 + ((i * 23) % 70) + '%',
                animationDelay: ((i * 0.35) % 3) + 's',
                fontSize: 20 + ((i * 11) % 22) + 'px',
              }}
            >
              {i % 3 ? '❤️' : '💕'}
            </span>
          ))}
        </div>
        <div className="giftCard" role="status">
          <Heart weight="fill" />
          <p>{gift.text || 'Just for you'}</p>
          {dismiss}
        </div>
      </div>
    )
  return (
    <div className="reveal">
      <div className={'giftCard ' + gift.kind} role="status">
        <button
          className="openGift"
          onClick={() => {
            open(true)
            reading?.()
          }}
        >
          {gift.photo ? <img src={photoUrl(gift.photo)} alt="" /> : <EnvelopeSimple weight="fill" />}
          <span>{gift.kind === 'letter' ? 'A letter for you' : gift.text || 'A photo for you'}</span>
        </button>
        {dismiss}
      </div>
    </div>
  )
}
// The newest gift goes in front, because it may be timed to this scene. Unopened ones
// return after it closes. A letter being read stays put.
export function arrange(all: Gift[], gift: Gift, reading: string, quiet: boolean) {
  const [front, ...rest] = all
  if (!front) return [gift]
  if (front.id === reading) return [front, gift, ...rest]
  // A heart shower already on screen has been seen, so it does not play again.
  return front.kind === 'hearts' && !quiet ? [gift, ...rest] : [gift, ...all]
}
// Quiet mode shows only a small button until the guest chooses to look.
export function GiftLayer({
  gift,
  quiet,
  close,
  reading,
}: {
  gift: Gift
  quiet: boolean
  close: () => void
  reading: () => void
}) {
  const [peek, look] = useState(false)
  if (quiet && !peek)
    return (
      <button className="pendingGift" aria-label="A gift is waiting" onClick={() => look(true)}>
        <GiftIcon weight="fill" />
      </button>
    )
  return <Reveal gift={gift} close={close} reading={reading} />
}
export function Keepsake({ gift }: { gift: Gift }) {
  const [opened, open] = useState(false)
  const label = giftNames[gift.kind]
  return (
    <>
      <button
        className="keepsake"
        disabled={gift.kind === 'hearts' && !gift.text}
        onClick={() => open(true)}
      >
        <KindIcon kind={gift.kind} />
        {label}
      </button>
      {opened && <GiftDialog gift={gift} close={() => open(false)} />}
    </>
  )
}
