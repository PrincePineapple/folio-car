import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { SpeechManager } from './SpeechManager.js'
import { SpeechQueue } from './SpeechQueue.js'

export class NarrationSystem
{
    constructor()
    {
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.speechManager = new SpeechManager()
        this.speechQueue = new SpeechQueue()
        
        this.isEnabled = true
        this.isMuted = false
        this.currentNarration = null
        
        this.pendingNarrations = new Map()
        
        this.setupQueueEvents()
    }

    setupQueueEvents()
    {
        this.speechQueue.events.on('playStart', (queueItem) =>
        {
            this.currentNarration = queueItem
            this.events.trigger('narrationStart', [ queueItem ])
        })

        this.speechQueue.events.on('playComplete', (queueItem) =>
        {
            this.currentNarration = null
            this.events.trigger('narrationComplete', [ queueItem ])
        })

        this.speechQueue.events.on('interrupted', (queueItem) =>
        {
            this.currentNarration = null
            this.events.trigger('narrationInterrupted', [ queueItem ])
        })

        this.speechQueue.events.on('queueEmpty', () =>
        {
            this.events.trigger('queueEmpty', [])
        })
    }

    enable()
    {
        this.isEnabled = true
        this.events.trigger('enabled', [])
    }

    disable()
    {
        this.isEnabled = false
        this.stopAll()
        this.events.trigger('disabled', [])
    }

    mute()
    {
        this.isMuted = true
        this.speechManager.pause()
        this.events.trigger('muted', [])
    }

    unmute()
    {
        this.isMuted = false
        this.speechManager.resume()
        this.events.trigger('unmuted', [])
    }

    narrate(text, options = {})
    {
        if(!this.isEnabled || this.isMuted)
        {
            console.log('Narration skipped (disabled/muted):', text)
            return null
        }

        const priority = options.priority || 'normal'
        
        if(options.interrupt && priority === 'high')
        {
            this.speechQueue.interrupt()
        }

        const id = this.speechQueue.addText(text, options)
        
        this.processQueueItem()
        
        return id
    }

    async processQueueItem()
    {
        if(this.speechQueue.isEmpty || !this.speechQueue.isPlaying)
        {
            return
        }

        const current = this.speechQueue.currentItem
        if(!current) return

        const item = current.item
        
        try
        {
            if(item.type === 'text')
            {
                await this.speechManager.speakWithFallback(item.text, item.options)
            }
            else if(item.type === 'audio')
            {
                await this.playAudio(item.path, item.options)
            }
            
            this.speechQueue.complete()
        }
        catch(error)
        {
            console.warn('Narration error:', error)
            this.speechQueue.complete()
        }
    }

    async playAudio(path, options = {})
    {
        return new Promise((resolve, reject) =>
        {
            try
            {
                const audio = this.game.audio.register({
                    path: path,
                    autoplay: true,
                    loop: false,
                    volume: options.volume ?? 0.8,
                    onPlay: () =>
                    {
                        this.events.trigger('audioPlay', [ path ])
                    }
                })

                audio.play()
                
                const checkComplete = setInterval(() =>
                {
                    if(!audio.howl.playing())
                    {
                        clearInterval(checkComplete)
                        resolve({ success: true, path: path })
                    }
                }, 100)

                setTimeout(() =>
                {
                    clearInterval(checkComplete)
                    resolve({ success: true, path: path, timeout: true })
                }, options.maxDuration || 30000)
            }
            catch(error)
            {
                reject(error)
            }
        })
    }

    narratePoint(point)
    {
        if(!point || !point.narration)
        {
            return null
        }

        return this.narrate(point.narration, {
            priority: 'normal',
            pointName: point.name
        })
    }

    scheduleNarration(text, delay, options = {})
    {
        const id = Date.now() + Math.random()
        
        const timeout = setTimeout(() =>
        {
            this.narrate(text, options)
            this.pendingNarrations.delete(id)
        }, delay)
        
        this.pendingNarrations.set(id, timeout)
        
        return id
    }

    cancelScheduled(id)
    {
        const timeout = this.pendingNarrations.get(id)
        if(timeout)
        {
            clearTimeout(timeout)
            this.pendingNarrations.delete(id)
            return true
        }
        return false
    }

    stopAll(clearQueue = true)
    {
        this.speechManager.stop()
        
        if(clearQueue)
        {
            this.speechQueue.clear(false)
        }
        
        for(const [id, timeout] of this.pendingNarrations)
        {
            clearTimeout(timeout)
        }
        this.pendingNarrations.clear()
        
        this.currentNarration = null
        this.events.trigger('stopped', [])
    }

    pause()
    {
        this.speechManager.pause()
        this.speechQueue.pause()
        this.events.trigger('paused', [])
    }

    resume()
    {
        this.speechManager.resume()
        this.speechQueue.resume()
        this.events.trigger('resumed', [])
    }

    getStatus()
    {
        return {
            isEnabled: this.isEnabled,
            isMuted: this.isMuted,
            isSpeaking: this.speechManager.isSpeaking,
            queueLength: this.speechQueue.length,
            currentNarration: this.currentNarration,
            speechSupported: this.speechManager.isSupported
        }
    }

    setVoice(voice)
    {
        return this.speechManager.setVoice(voice)
    }

    setRate(rate)
    {
        this.speechManager.setRate(rate)
    }

    setPitch(pitch)
    {
        this.speechManager.setPitch(pitch)
    }

    setVolume(volume)
    {
        this.speechManager.setVolume(volume)
    }
}
