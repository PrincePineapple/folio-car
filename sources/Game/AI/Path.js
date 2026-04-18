import { Events } from '../Events.js'
import { PathPoint } from './PathPoint.js'

export class Path
{
    static MODE_ONCE = 'once'
    static MODE_LOOP = 'loop'
    static MODE_PINGPONG = 'pingpong'

    constructor(options = {})
    {
        this.name = options.name ?? 'unnamed_path'
        this.points = []
        this.mode = options.mode ?? Path.MODE_ONCE
        this.defaultSpeed = options.defaultSpeed ?? 1
        this.loopDelay = options.loopDelay ?? 0
        
        this.events = new Events()
        
        if(options.points && Array.isArray(options.points))
        {
            for(const pointData of options.points)
            {
                if(pointData instanceof PathPoint)
                {
                    this.points.push(pointData)
                }
                else
                {
                    this.points.push(new PathPoint(pointData))
                }
            }
        }
    }

    get length()
    {
        return this.points.length
    }

    get isEmpty()
    {
        return this.points.length === 0
    }

    get hasMultiplePoints()
    {
        return this.points.length > 1
    }

    getPoint(index)
    {
        if(this.isEmpty) return null
        return this.points[index % this.points.length]
    }

    getFirstPoint()
    {
        return this.isEmpty ? null : this.points[0]
    }

    getLastPoint()
    {
        return this.isEmpty ? null : this.points[this.points.length - 1]
    }

    getNextIndex(currentIndex, direction = 1)
    {
        if(this.isEmpty) return -1
        
        const nextIndex = currentIndex + direction
        
        if(this.mode === Path.MODE_ONCE)
        {
            if(nextIndex >= this.points.length || nextIndex < 0)
            {
                return -1
            }
        }
        else if(this.mode === Path.MODE_LOOP)
        {
            return nextIndex % this.points.length
        }
        else if(this.mode === Path.MODE_PINGPONG)
        {
            if(nextIndex >= this.points.length)
            {
                return this.points.length - 2
            }
            else if(nextIndex < 0)
            {
                return 1
            }
        }
        
        return nextIndex
    }

    findClosestPoint(position)
    {
        if(this.isEmpty) return null
        
        let closestIndex = 0
        let closestDistance = Infinity
        
        for(let i = 0; i < this.points.length; i++)
        {
            const distance = this.points[i].distance2To(position)
            if(distance < closestDistance)
            {
                closestDistance = distance
                closestIndex = i
            }
        }
        
        return {
            index: closestIndex,
            point: this.points[closestIndex],
            distance: closestDistance
        }
    }

    addPoint(point)
    {
        if(point instanceof PathPoint)
        {
            this.points.push(point)
        }
        else
        {
            this.points.push(new PathPoint(point))
        }
        this.events.trigger('pointAdded', [ this.points.length - 1, this.points[this.points.length - 1] ])
        return this
    }

    insertPoint(index, point)
    {
        const actualIndex = Math.max(0, Math.min(index, this.points.length))
        const pathPoint = point instanceof PathPoint ? point : new PathPoint(point)
        this.points.splice(actualIndex, 0, pathPoint)
        this.events.trigger('pointInserted', [ actualIndex, pathPoint ])
        return this
    }

    removePoint(index)
    {
        if(index < 0 || index >= this.points.length) return null
        const removed = this.points.splice(index, 1)[0]
        this.events.trigger('pointRemoved', [ index, removed ])
        return removed
    }

    clear()
    {
        const oldPoints = [ ...this.points ]
        this.points = []
        this.events.trigger('cleared', [ oldPoints ])
        return this
    }

    reverse()
    {
        this.points.reverse()
        this.events.trigger('reversed', [ this.points ])
        return this
    }

    clone()
    {
        return new Path({
            name: this.name + '_clone',
            mode: this.mode,
            defaultSpeed: this.defaultSpeed,
            loopDelay: this.loopDelay,
            points: this.points.map(p => p.clone())
        })
    }

    getTotalDistance()
    {
        if(this.points.length < 2) return 0
        
        let total = 0
        for(let i = 0; i < this.points.length - 1; i++)
        {
            total += this.points[i].distance2To(this.points[i + 1])
        }
        return total
    }

    static createSimplePath(startPosition, endPosition, options = {})
    {
        return new Path({
            name: options.name ?? 'simple_path',
            mode: options.mode ?? Path.MODE_ONCE,
            points: [
                { position: startPosition, name: 'start' },
                { position: endPosition, name: 'end' }
            ]
        })
    }
}
