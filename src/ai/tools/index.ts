import type { Guild } from 'discord.js'
import type { Tool } from '../makeTool'
import { tavilySearchTool, tavilyExtractTool, researchTool } from './tavily'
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
  viewImageTool,
  readFileTool,
} from './discord'
import { searchMessagesTool, toolLogTool } from './history'
import { platesTools } from './plates'
import { readMemoryTool } from './memory'

export { startWorkTool } from './work'

export function chatTools(p: {
  guild: Guild
  senderId: string
  channelId: string
  trustedUrls: Set<string>
}): Tool<any>[] {
  return [
    tavilySearchTool(p.trustedUrls),
    tavilyExtractTool(p.trustedUrls),
    researchTool(p.trustedUrls),
    createReminderTool(p.guild, p.senderId),
    deleteReminderTool(),
    listRemindersTool(),
    deleteCategoryTool(p.guild),
    renameCategoryTool(p.guild),
    editChannelTool(p.guild),
    searchMessagesTool(),
    readMemoryTool(p.guild),
    pinMessageTool(p.guild),
    postMessageTool(p.guild),
    editMessageTool(p.guild),
    setChannelCategoryTool(p.guild),
    toolLogTool(p.channelId),
    ...platesTools(),
    createChannelTool(p.guild),
    createThreadTool(p.guild),
    channelTreeTool(p.guild),
    viewImageTool(p.guild),
    readFileTool(p.guild),
  ]
}
