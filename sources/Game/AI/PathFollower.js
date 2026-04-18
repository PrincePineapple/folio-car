import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { clamp, smallestAngle } from '../utilities/maths.js'
import * as THREE from 'three/webgpu'

export class PathFollower
{
    constructor(options = {})
    {
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.path = null
        this.currentPointIndex = -1
        this.nextPointIndex = -1
        
        this.isFollowing = false
        this.isPaused = false
        this.isWaiting = false
        
        this.lookaheadDistance = options.lookaheadDistance ?? 10
        this.arrivalThreshold = options.arrivalThreshold ?? 3
        this.stayDuration = 0
        this.stayStartTime = 0
        
        this.currentPosition = new THREE.Vector2()
        this.currentYaw = 0
        this.currentSpeed = 0
        
        this.targetPosition = null
        this.targetYaw = 0
        this.targetSpeed = 0
        
        this.direction = 1
    }

    setPath(path, startIndex = 0)
    {
        if(!path || path.isEmpty)
        {
            console.warn('PathFollower: Invalid or empty path')
            return false
        }
        
        this.path = path
        this.currentPointIndex = clamp(startIndex, 0, path.length - 1)
        this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
        
        this.events.trigger('pathSet', [ path, this.currentPointIndex ])
        
        return true
    }

    start(startIndex = null)
    {
        if(!this.path)
        {
            console.warn('PathFollower: No path set')
            return false
        }
        
        if(startIndex !== null)
        {
            this.currentPointIndex = clamp(startIndex, 0, this.path.length - 1)
        }
        
        this.isFollowing = true
        this.isPaused = false
        this.isWaiting = false
        this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
        
        this.events.trigger('start', [ this.currentPointIndex ])
        
        return true
    }

    pause()
    {
        if(!this.isFollowing) return false
        
        this.isPaused = true
        this.events.trigger('pause', [])
        return true
    }

    resume()
    {
        if(!this.isPaused) return false
        
        this.isPaused = false
        this.events.trigger('resume', [])
        return true
    }

    stop()
    {
        this.isFollowing = false
        this.isPaused = false
        this.isWaiting = false
        this.currentPointIndex = -1
        this.nextPointIndex = -1
        this.targetPosition = null
        this.stayDuration = 0
        
        this.events.trigger('stop', [])
    }

    update(currentPosition2, currentYaw, currentSpeed, deltaTime = 0.016)
    {
        this.currentPosition.copy(currentPosition2)
        this.currentYaw = currentYaw
        this.currentSpeed = currentSpeed
        
        if(!this.isFollowing || this.isPaused || !this.path)
        {
            return {
                isFollowing: false,
                targetYaw: currentYaw,
                targetSpeed: 0,
                currentPoint: null,
                nextPoint: null
            }
        }
        
        if(this.isWaiting)
        {
            const elapsed = this.game.ticker.elapsed - this.stayStartTime
            if(elapsed >= this.stayDuration)
            {
                this.isWaiting = false
                this.advanceToNextPoint()
            }
            else
            {
                return {
                    isFollowing: true,
                    isWaiting: true,
                    targetYaw: this.targetYaw,
                    targetSpeed: 0,
                    currentPoint: this.currentPoint,
                    nextPoint: null,
                    waitRemaining: this.stayDuration - elapsed
                }
            }
        }
        
        const currentPoint = this.path.getPoint(this.currentPointIndex)
        const nextPoint = this.nextPointIndex >= 0 ? this.path.getPoint(this.nextPointIndex) : null
        
        this.currentPoint = currentPoint
        
        if(!nextPoint)
        {
            this.handleLastPoint(currentPoint)
        }
        else
        {
            this.handlePathSegment(currentPoint, nextPoint)
        }
        
        return {
            isFollowing: this.isFollowing,
            isWaiting: this.isWaiting,
            targetYaw: this.targetYaw,
            targetSpeed: this.targetSpeed,
            currentPoint: currentPoint,
            nextPoint: nextPoint,
            currentPointIndex: this.currentPointIndex,
            nextPointIndex: this.nextPointIndex
        }
    }

    handleLastPoint(currentPoint)
    {
        const distanceToPoint = Math.hypot(
            this.currentPosition.x - currentPoint.position2.x,
            this.currentPosition.y - currentPoint.position2.y
        )
        
        if(distanceToPoint <= currentPoint.reachThreshold)
        {
            if(currentPoint.stayDuration > 0)
            {
                this.startWaiting(currentPoint)
            }
            else
            {
                this.events.trigger('pathComplete', [ currentPoint ])
                
                if(this.path.mode === 'loop')
                {
                    this.currentPointIndex = 0
                    this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
                }
                else
                {
                    this.stop()
                }
            }
        }
        else
        {
            this.targetPosition = currentPoint.position2
            this.targetYaw = currentPoint.rotation
            this.targetSpeed = this.calculateSpeed(currentPoint)
        }
    }

    handlePathSegment(currentPoint, nextPoint)
    {
        const distanceToCurrent = Math.hypot(
            this.currentPosition.x - currentPoint.position2.x,
            this.currentPosition.y - currentPoint.position2.y
        )
        
        const distanceToNext = Math.hypot(
            this.currentPosition.x - nextPoint.position2.x,
            this.currentPosition.y - nextPoint.position2.y
        )
        
        if(distanceToNext <= nextPoint.reachThreshold)
        {
            this.events.trigger('pointReached', [ nextPoint, this.nextPointIndex ])
            
            if(nextPoint.stayDuration > 0)
            {
                this.startWaiting(nextPoint)
            }
            else
            {
                this.advanceToNextPoint()
            }
        }
        else
        {
            this.targetPosition = this.calculateLookaheadPoint(currentPoint, nextPoint)
            this.targetYaw = Math.atan2(
                this.targetPosition.y - this.currentPosition.y,
                this.targetPosition.x - this.currentPosition.x
            )
            this.targetSpeed = this.calculateSpeed(currentPoint, nextPoint, distanceToNext)
        }
    }

    calculateLookaheadPoint(currentPoint, nextPoint)
    {
        const p1 = currentPoint.position2
        const p2 = nextPoint.position2
        
        const dx = p2.x - p1.x
        const dy = p2.y - p1.y
        const segmentLength = Math.hypot(dx, dy)
        
        if(segmentLength < 0.01)
        {
            return p2
        }
        
        const segmentDirX = dx / segmentLength
        const segmentDirY = dy / segmentLength
        
        const toCurrentX = this.currentPosition.x - p1.x
        const toCurrentY = this.currentPosition.y - p1.y
        
        const projection = toCurrentX * segmentDirX + toCurrentY * segmentDirY
        
        const lookahead = Math.min(projection + this.lookaheadDistance, segmentLength)
        
        return new THREE.Vector2(
            p1.x + segmentDirX * lookahead,
            p1.y + segmentDirY * lookahead
        )
    }

    calculateSpeed(currentPoint, nextPoint = null, distanceToNext = Infinity)
    {
        let baseSpeed = this.path.defaultSpeed
        
        if(nextPoint)
        {
            baseSpeed = (currentPoint.speedMultiplier + nextPoint.speedMultiplier) / 2 * baseSpeed
        }
        else
        {
            baseSpeed = currentPoint.speedMultiplier * baseSpeed
        }
        
        const slowDownDistance = 20
        if(distanceToNext < slowDownDistance)
        {
            const slowDownFactor = distanceToNext / slowDownDistance
            baseSpeed *= Math.max(0.3, slowDownFactor)
        }
        
        return clamp(baseSpeed, 0, 1)
    }

    advanceToNextPoint()
    {
        this.currentPointIndex = this.nextPointIndex
        this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
        
        if(this.currentPointIndex === 0 && this.path.mode === 'loop' && this.path.loopDelay > 0)
        {
            const currentPoint = this.path.getPoint(0)
            this.stayDuration = this.path.loopDelay
            this.stayStartTime = this.game.ticker.elapsed
            this.isWaiting = true
            this.currentPoint = currentPoint
            this.targetYaw = currentPoint.rotation
            this.targetSpeed = 0
            
            this.events.trigger('loopDelayStart', [ this.path.loopDelay ])
        }
    }

    startWaiting(point)
    {
        this.isWaiting = true
        this.stayDuration = point.stayDuration
        this.stayStartTime = this.game.ticker.elapsed
        this.currentPoint = point
        this.targetYaw = point.rotation
        this.targetSpeed = 0
        
        this.events.trigger('waitStart', [ point, this.stayDuration ])
    }

    setDirection(direction)
    {
        this.direction = direction > 0 ? 1 : -1
        if(this.path && this.isFollowing)
        {
            this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
        }
    }

    reverse()
    {
        this.setDirection(-this.direction)
        this.events.trigger('reverse', [ this.direction ])
    }

    teleportToPoint(index)
    {
        if(!this.path) return false
        
        index = clamp(index, 0, this.path.length - 1)
        this.currentPointIndex = index
        this.nextPointIndex = this.path.getNextIndex(this.currentPointIndex, this.direction)
        
        const point = this.path.getPoint(index)
        this.events.trigger('teleport', [ point, index ])
        
        return point
    }

    getStatus()
    {
        return {
            isFollowing: this.isFollowing,
            isPaused: this.isPaused,
            isWaiting: this.isWaiting,
            path: this.path,
            currentPointIndex: this.currentPointIndex,
            nextPointIndex: this.nextPointIndex,
            currentPoint: this.currentPoint,
            targetPosition: this.targetPosition,
            targetYaw: this.targetYaw,
            targetSpeed: this.targetSpeed,
            direction: this.direction
        }
    }
}
