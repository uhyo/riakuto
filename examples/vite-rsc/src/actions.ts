'use server'

import { messages } from './messages.ts'

export async function addMessage(data: FormData) {
  messages.push(String(data.get('text')))
}

export async function greet(_previous: string, data: FormData) {
  return `Hello, ${data.get('name')}!`
}
