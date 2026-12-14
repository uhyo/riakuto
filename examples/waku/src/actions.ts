'use server'

import { requestRefresh } from 'waku/router/server'
import { messages } from './messages'

export async function addMessage(data: FormData) {
  messages.push(String(data.get('text')))
  // Render the page again, with the new message, for the client that called the action.
  requestRefresh()
}

export async function greet(_previous: string, data: FormData) {
  return `Hello, ${data.get('name')}!`
}
