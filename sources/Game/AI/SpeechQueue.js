import { Events } from '../Events.js'

export class SpeechQueue
{
    constructor()
    {
        this.queue = []
        this.isPlaying = false
        this.currentItem = null
        this.events = new Events()
        this.isPaused = false
        this.pausedAt = 0
    }

    get length()
    {
        return this.queue.length
    }

    get isEmpty()
    {
        return this.queue.length === 0
    }

    add(item, priority = 'normal')
    {
        const queueItem = {
            id: Date.now() + Math.random(),
            item: item,
            priority: priority,
            addedAt: Date.now()
        }

        if(priority === 'high')
        {
            this.queue.unshift(queueItem)
        }
        else
        {
            this.queue.push(queueItem)
        }

        this.events.trigger('added', [ queueItem, this.queue.length ])

        if(!this.isPlaying && !this.isPaused)
        {
            this.playNext()
        }

        return queueItem.id
    }

    addText(text, options = {})
    {
        return this.add({
            type: 'text',
            text: text,
            options: options
        }, options.priority || 'normal')
    }

    addAudio(audioPath, options = {})
    {
        return this.add({
            type: 'audio',
            path: audioPath,
            options: options
        }, options.priority || 'normal')
    }

    playNext()
    {
        if(this.isEmpty || this.isPlaying || this.isPaused)
        {
            return false
        }

        const queueItem = this.queue.shift()
        this.currentItem = queueItem
        this.isPlaying = true

        this.events.trigger('playStart', [ queueItem ])

        return true
    }

    complete()
    {
        if(!this.isPlaying) return

        const completedItem = this.currentItem
        this.currentItem = null
        this.isPlaying = false

        this.events.trigger('playComplete', [ completedItem ])

        if(!this.isEmpty && !this.isPaused)
        {
            this.playNext()
        }
        else if(this.isEmpty)
        {
            this.events.trigger('queueEmpty', [])
        }
    }

    interrupt()
    {
        const wasPlaying = this.isPlaying
        const interruptedItem = this.currentItem

        this.currentItem = null
        this.isPlaying = false
        this.isPaused = false

        if(wasPlaying)
        {
            this.events.trigger('interrupted', [ interruptedItem ])
        }

        return wasPlaying
    }

    clear(interruptCurrent = true)
    {
        if(interruptCurrent && this.isPlaying)
        {
            this.interrupt()
        }

        const oldQueue = [ ...this.queue ]
        this.queue = []

        if(oldQueue.length > 0)
        {
            this.events.trigger('cleared', [ oldQueue ])
        }

        return oldQueue.length
    }

    pause()
    {
        if(this.isPaused) return false

        this.isPaused = true
        this.pausedAt = Date.now()
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isPaused) return false

        this.isPaused = false
        this.pausedAt = 0
        this.events.trigger('resumed', [])

        if(!this.isPlaying && !this.isEmpty)
        {
            this.playNext()
        }

        return true
    }

    remove(id)
    {
        const index = this.queue.findIndex(item => item.id === id)
        if(index === -1) return null

        const removed = this.queue.splice(index, 1)[0]
        this.events.trigger('removed', [ removed, index ])
        return removed
    }

    getQueueInfo()
    {
        return {
            length: this.queue.length,
            isPlaying: this.isPlaying,
            isPaused: this.isPaused,
            currentItem: this.currentItem,
            nextItems: this.queue.slice(0, 5)
        }
    }
}
