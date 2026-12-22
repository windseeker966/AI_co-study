import * as mockApi from './mock'
import * as realApi from './real'

/** 默认使用内置 mock 数据；设置 VITE_USE_MOCK=false 切换到真实 FastAPI 服务。 */
export const USE_MOCK = (import.meta.env.VITE_USE_MOCK ?? 'true') !== 'false'

const api = (USE_MOCK ? mockApi : realApi) as unknown as typeof mockApi

export const listSessions = api.listSessions
export const createSession = api.createSession
export const renameSession = api.renameSession
export const deleteSession = api.deleteSession
export const listMessages = api.listMessages
export const sendMessageStream = api.sendMessageStream
export const transcribeAudio = api.transcribeAudio

export const uploadVisionImage = api.uploadVisionImage
export const recognizeVision = api.recognizeVision
export const explainVision = api.explainVision
export const saveVisionSession = api.saveVisionSession

export const listDocuments = api.listDocuments
export const uploadDocument = api.uploadDocument
export const getDocument = api.getDocument
export const listChunks = api.listChunks
export const reindexDocument = api.reindexDocument
export const deleteDocument = api.deleteDocument

export const listPersonas = api.listPersonas
export const listAgents = api.listAgents
export const createAgent = api.createAgent
export const updateAgent = api.updateAgent
export const deleteAgent = api.deleteAgent
export const setCurrentAgent = api.setCurrentAgent

export const getProfile = api.getProfile
export const setProfileSwitch = api.setProfileSwitch
export const clearProfile = api.clearProfile
export const getProfileReport = api.getProfileReport
export const listMastery = api.listMastery
export const patchAdaptation = api.patchAdaptation

export const listMistakes = api.listMistakes
export const getMistake = api.getMistake
export const listKnowledgePoints = api.listKnowledgePoints
export const createKnowledgePoint = api.createKnowledgePoint
export const getMistakeStats = api.getMistakeStats
export const createMistake = api.createMistake
export const updateMistake = api.updateMistake
export const deleteMistake = api.deleteMistake
export const submitAttempt = api.submitAttempt
export const correctLatestAttempt = api.correctLatestAttempt

export const listGoals = api.listGoals
export const createGoal = api.createGoal
export const updateGoal = api.updateGoal
export const listPlans = api.listPlans
export const getPlan = api.getPlan
export const generatePlan = api.generatePlan
export const createPlan = api.createPlan
export const updatePlan = api.updatePlan
export const deletePlan = api.deletePlan
export const addTask = api.addTask
export const updateTask = api.updateTask
export const deleteTask = api.deleteTask

export const fileUrl = api.fileUrl
export const currentModelStatus = api.currentModelStatus
export const getHealth = api.getHealth

export { ApiError, errorMessage, isAbortError, isModelConfigError } from './errors'
export type * from './types'
