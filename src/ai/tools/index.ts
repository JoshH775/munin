import type { Client, Guild } from 'discord.js'
import type { Tool } from '../makeTool'
import { tavilySearchTool, tavilyExtractTool } from './tavily'
import { createReminderTool, deleteReminderTool, listRemindersTool } from './reminders'
import {
  channelTreeTool,
  createChannelTool,
  createThreadTool,
  deleteCategoryTool,
  setChannelCategoryTool,
  renameCategoryTool,
  editChannelTool,
  postMessageTool,
  editMessageTool,
  pinMessageTool,
} from './discord'
import { searchMessagesTool, toolLogTool } from './history'
import { platesTools } from './plates'

export { startWorkTool } from './work'

// The chat model's tools, shared by the message handler and the eval runner.
export function chatTools(p: {
  client: Client
  guild: Guild
  senderId: string
  channelId: string
  trustedUrls: Set<string>
}): Tool<any>[] {
  return [
    tavilySearchTool(p.trustedUrls),
    tavilyExtractTool(p.trustedUrls),
    createReminderTool(p.client, p.senderId),
    deleteReminderTool(),
    listRemindersTool(),
    deleteCategoryTool(p.client),
    renameCategoryTool(p.client),
    editChannelTool(p.client),
    searchMessagesTool(),
    pinMessageTool(p.client),
    postMessageTool(p.client),
    editMessageTool(p.client),
    setChannelCategoryTool(p.client),
    toolLogTool(p.channelId),
    ...platesTools(),
    createChannelTool(p.guild),
    createThreadTool(p.guild),
    channelTreeTool(p.client, p.guild),
  ]
}
