import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { Path } from './Path.js'
import { PathPoint } from './PathPoint.js'
import { tourPaths, createPathFromData } from '../../data/tourPaths.js'
import * as THREE from 'three/webgpu'

export class PathPlanner
{
    constructor()
    {
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.registeredPaths = new Map()
        this.pathConnections = new Map()
        
        this.defaultPathName = 'defaultTour'
        
        this.loadDefaultPaths()
    }

    loadDefaultPaths()
    {
        for(const [name, pathData] of Object.entries(tourPaths))
        {
            const path = this.registerPath(pathData, name)
            
            if(path)
            {
                this.events.trigger('pathLoaded', [ name, path ])
            }
        }
    }

    registerPath(pathData, name = null)
    {
        const pathName = name || pathData.name || ('path_' + Date.now())
        
        let path
        if(pathData instanceof Path)
        {
            path = pathData
        }
        else
        {
            path = new Path({
                name: pathName,
                mode: pathData.mode || Path.MODE_ONCE,
                defaultSpeed: pathData.defaultSpeed || 0.7,
                loopDelay: pathData.loopDelay || 0,
                points: pathData.points
            })
        }
        
        this.registeredPaths.set(pathName, path)
        
        return path
    }

    getPath(name)
    {
        return this.registeredPaths.get(name) || null
    }

    getAllPaths()
    {
        const result = {}
        for(const [name, path] of this.registeredPaths)
        {
            result[name] = path
        }
        return result
    }

    getPathNames()
    {
        return Array.from(this.registeredPaths.keys())
    }

    findClosestPathPoint(position)
    {
        let closestPath = null
        let closestPoint = null
        let closestDistance = Infinity
        
        for(const [pathName, path] of this.registeredPaths)
        {
            const result = path.findClosestPoint(position)
            if(result && result.distance < closestDistance)
            {
                closestDistance = result.distance
                closestPoint = result.point
                closestPath = path
            }
        }
        
        if(!closestPoint) return null
        
        return {
            path: closestPath,
            point: closestPoint,
            distance: closestDistance
        }
    }

    planPath(startPosition, endPosition, options = {})
    {
        const startResult = this.findClosestPathPoint(startPosition)
        const endResult = this.findClosestPathPoint(endPosition)
        
        if(!startResult || !endResult)
        {
            return this.createDirectPath(startPosition, endPosition, options)
        }
        
        if(startResult.path === endResult.path)
        {
            return this.createPathSegment(
                startResult.path,
                startResult.point,
                endResult.point,
                options
            )
        }
        
        return this.createMultiPathRoute(
            startResult,
            endResult,
            options
        )
    }

    createDirectPath(startPosition, endPosition, options = {})
    {
        return {
            type: 'direct',
            name: options.name || 'direct_path',
            mode: Path.MODE_ONCE,
            defaultSpeed: options.defaultSpeed || 0.8,
            points: [
                {
                    name: 'start',
                    position: startPosition.clone ? startPosition.clone() : new THREE.Vector3(startPosition.x, startPosition.y, startPosition.z),
                    rotation: 0
                },
                {
                    name: 'end',
                    position: endPosition.clone ? endPosition.clone() : new THREE.Vector3(endPosition.x, endPosition.y, endPosition.z),
                    rotation: 0,
                    narration: options.narration || 'Arrived at destination.'
                }
            ]
        }
    }

    createPathSegment(path, startPoint, endPoint, options = {})
    {
        const points = []
        let startIndex = -1
        let endIndex = -1
        
        for(let i = 0; i < path.length; i++)
        {
            const point = path.getPoint(i)
            if(point === startPoint) startIndex = i
            if(point === endPoint) endIndex = i
        }
        
        if(startIndex === -1 || endIndex === -1)
        {
            return this.createDirectPath(
                startPoint.position,
                endPoint.position,
                options
            )
        }
        
        if(startIndex <= endIndex)
        {
            for(let i = startIndex; i <= endIndex; i++)
            {
                points.push(path.getPoint(i).clone())
            }
        }
        else
        {
            for(let i = startIndex; i < path.length; i++)
            {
                points.push(path.getPoint(i).clone())
            }
            for(let i = 0; i <= endIndex; i++)
            {
                points.push(path.getPoint(i).clone())
            }
        }
        
        return {
            type: 'segment',
            sourcePath: path.name,
            name: options.name || (path.name + '_segment'),
            mode: Path.MODE_ONCE,
            defaultSpeed: options.defaultSpeed || path.defaultSpeed,
            points: points
        }
    }

    createMultiPathRoute(startResult, endResult, options = {})
    {
        const directPath = this.createDirectPath(
            startResult.point.position,
            endResult.point.position,
            options
        )
        
        directPath.type = 'multi_route'
        directPath.startPath = startResult.path.name
        directPath.endPath = endResult.path.name
        
        return directPath
    }

    createPathFromRespawns(respawnNames, options = {})
    {
        if(!this.game.respawns)
        {
            console.warn('PathPlanner: Respawns not available')
            return null
        }
        
        const points = []
        
        for(const name of respawnNames)
        {
            const respawn = this.game.respawns.getByName(name)
            if(respawn)
            {
                points.push({
                    name: name,
                    position: respawn.position.clone(),
                    rotation: respawn.rotation,
                    narration: options.narrations?.[name] || `This is the ${name} area.`
                })
            }
        }
        
        if(points.length === 0)
        {
            console.warn('PathPlanner: No valid respawns found')
            return null
        }
        
        return {
            type: 'respawn_path',
            name: options.name || 'respawn_path_' + Date.now(),
            mode: options.mode || Path.MODE_ONCE,
            defaultSpeed: options.defaultSpeed || 0.7,
            points: points
        }
    }

    connectPaths(fromPathName, toPathName, connectionPointName = null)
    {
        const fromPath = this.registeredPaths.get(fromPathName)
        const toPath = this.registeredPaths.get(toPathName)
        
        if(!fromPath || !toPath)
        {
            console.warn('PathPlanner: Paths not found for connection')
            return false
        }
        
        let connectionKey = `${fromPathName}_${toPathName}`
        
        this.pathConnections.set(connectionKey, {
            from: fromPathName,
            to: toPathName,
            connectionPoint: connectionPointName
        })
        
        this.events.trigger('pathConnected', [ fromPathName, toPathName, connectionPointName ])
        
        return true
    }

    getConnectedPaths(pathName)
    {
        const connections = []
        
        for(const [key, connection] of this.pathConnections)
        {
            if(connection.from === pathName)
            {
                connections.push({
                    to: connection.to,
                    connectionPoint: connection.connectionPoint
                })
            }
        }
        
        return connections
    }

    smoothPath(pathData, options = {})
    {
        if(!pathData || pathData.points.length < 3)
        {
            return pathData
        }
        
        const smoothedPoints = []
        const points = pathData.points
        
        for(let i = 0; i < points.length; i++)
        {
            if(i === 0 || i === points.length - 1)
            {
                smoothedPoints.push(points[i])
            }
            else
            {
                const prev = points[i - 1]
                const current = points[i]
                const next = points[i + 1]
                
                const smoothedPosition = new THREE.Vector3()
                smoothedPosition.lerpVectors(prev.position, next.position, 0.5)
                smoothedPosition.lerp(current.position, 0.5)
                
                const smoothedPoint = {
                    ...current,
                    position: smoothedPosition
                }
                
                smoothedPoints.push(smoothedPoint)
            }
        }
        
        return {
            ...pathData,
            points: smoothedPoints,
            isSmoothed: true
        }
    }

    addPathPoint(pathName, pointData, index = -1)
    {
        const path = this.registeredPaths.get(pathName)
        if(!path) return false
        
        const point = new PathPoint(pointData)
        
        if(index < 0)
        {
            path.addPoint(point)
        }
        else
        {
            path.insertPoint(index, point)
        }
        
        this.events.trigger('pointAdded', [ pathName, point, path.points.length - 1 ])
        
        return true
    }

    removePathPoint(pathName, index)
    {
        const path = this.registeredPaths.get(pathName)
        if(!path) return null
        
        const removed = path.removePoint(index)
        
        if(removed)
        {
            this.events.trigger('pointRemoved', [ pathName, removed, index ])
        }
        
        return removed
    }

    validatePath(pathData)
    {
        if(!pathData) return { valid: false, error: 'No path data' }
        if(!pathData.points || !Array.isArray(pathData.points))
        {
            return { valid: false, error: 'Points must be an array' }
        }
        if(pathData.points.length < 2)
        {
            return { valid: false, error: 'Path must have at least 2 points' }
        }
        
        for(let i = 0; i < pathData.points.length; i++)
        {
            const point = pathData.points[i]
            if(!point.position)
            {
                return { 
                    valid: false, 
                    error: `Point ${i} missing position` 
                }
            }
        }
        
        return { valid: true, warnings: [] }
    }

    getStatus()
    {
        return {
            pathCount: this.registeredPaths.size,
            pathNames: this.getPathNames(),
            connectionCount: this.pathConnections.size,
            defaultPath: this.defaultPathName
        }
    }
}
