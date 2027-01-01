// A short message at the bottom of the screen after a change, with Undo when the change can be taken back.
// It is a popover, so it shows above open windows too.

let timer = 0

const box = () => document.getElementById('toast') as HTMLElement

function hide() {
  clearTimeout(timer)
  if (box().matches(':popover-open')) box().hidePopover()
}

export function toast(text: string, undo?: () => void) {
  const node = box()
  node.querySelector('span')!.textContent = text
  const button = node.querySelector('button')!
  button.hidden = !undo
  button.onclick = () => {
    hide()
    undo?.()
  }
  hide()
  // An open window makes the rest of the page untouchable, so the message goes inside it to keep Undo working.
  const open = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal')).pop()
  const host = open ?? document.body
  if (node.parentElement !== host) host.append(node)
  node.showPopover()
  timer = window.setTimeout(hide, undo ? 6000 : 3000)
}
