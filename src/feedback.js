// clish's feedback widget: a 4 px notch on the right edge (plus the menu's
// "feedback" button) that opens a panel for a note, a screenshot, or a
// pointed-at part of the page. Submissions go to clish.dev under project RB.
//
// Only loaded on the live hosts clish accepts submits from (never localhost,
// so local dev and the tools/ checks stay offline and never hit Turnstile),
// and hidden whenever you are actively playing so the notch and shortcut never
// get in the way of a fight.

export const FEEDBACK_SCRIPT_SRC = 'https://clish.dev/pub/widget.js'
export const FEEDBACK_PROJECT = typeof __FEEDBACK_PROJECT__ !== 'undefined' ? __FEEDBACK_PROJECT__ : 'RB'
export const FEEDBACK_HOSTS = typeof __FEEDBACK_HOSTS__ !== 'undefined' ? __FEEDBACK_HOSTS__ : ['rattleboom.com', 'www.rattleboom.com']
const SCRIPT_ID = 'clish-feedback-widget'

let visible = null
let user = undefined
let wired = false

function showButtons(on) {
  for (const b of document.querySelectorAll('[data-feedback]')) b.hidden = !on
}

function apply() {
  if (typeof window.clishFeedback !== 'function') return
  showButtons(true)
  window.clishFeedback({ user, hidden: !visible })
}

function inject() {
  if (typeof window.clishFeedback === 'function') return apply()
  if (document.getElementById(SCRIPT_ID)) return
  const s = document.createElement('script')
  s.id = SCRIPT_ID
  s.async = true
  s.src = FEEDBACK_SCRIPT_SRC
  s.dataset.project = FEEDBACK_PROJECT
  if (user) s.dataset.user = user
  s.addEventListener('load', apply, { once: true })
  document.head.append(s)
}

/** Wire the menu's feedback buttons and load the widget on live hosts. */
export function wireFeedback(initialUser) {
  user = initialUser?.trim() || undefined
  if (!wired) {
    wired = true
    for (const b of document.querySelectorAll('[data-feedback]')) {
      b.addEventListener('click', openFeedback)
    }
  }
  setFeedbackVisible(true)
}

/** Show on non-gameplay screens; hide (closing any open panel and draft) in play. */
export function setFeedbackVisible(next) {
  const want = !!next
  if (want === visible) return
  visible = want
  if (typeof window.clishFeedback === 'function') return apply()
  if (want && FEEDBACK_HOSTS.includes(location.hostname)) inject()
}

/** Attach the player's current callsign to any feedback they send. */
export function setFeedbackUser(next) {
  const clean = next?.trim() || undefined
  if (clean === user) return
  user = clean
  if (typeof window.clishFeedback === 'function') window.clishFeedback({ user })
}

/** Open the feedback panel when the widget is loaded. */
export function openFeedback() {
  if (typeof window.clishFeedback !== 'function') return false
  window.clishFeedback({ user, open: true })
  return true
}
