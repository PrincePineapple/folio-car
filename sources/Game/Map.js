import { clamp } from 'three/src/math/MathUtils.js'
import { Game } from './Game.js'

export class Map
{
    constructor()
    {
        this.game = Game.getInstance()

        this.initiated = false
        this.modal = this.game.modals.items.get('map')
        this.element = this.modal.element.querySelector('.js-map-container')

        this.setTrigger()
        this.setInputs()

        this.modal.events.on('open', () =>
        {
            if(!this.initiated)
                this.init()

            this.texture.update()
            this.updateNavigationUI()
        })
    }

    init()
    {
        this.initiated = true
        
        this.setLocations()
        this.setPlayer()
        this.setTexture()
        this.setNavigationTarget()
        this.setNavigationEvents()

        this.game.ticker.events.on('tick', () =>
        {
            this.update()
        }, 14)
    }

    setLocations()
    {
        this.locations = {}
        this.locations.items = [
            { name: 'Achievements', respawnName: 'achievements', offset: { x: 0, y: -0.01 } },
            { name: 'Altar', respawnName: 'altar', offset: { x: 0, y: -0.05 } },
            { name: 'Behind<br /> the scene', respawnName: 'behindTheScene', offset: { x: 0.01, y: 0 } },
            { name: 'Bowling', respawnName: 'bowling', offset: { x: -0.08, y: 0.03 } },
            { name: 'Career', respawnName: 'career', offset: { x: 0, y: -0.06 } },
            { name: 'Circuit', respawnName: 'circuit', offset: { x: -0.08, y: -0.05 } },
            { name: 'Cookie', respawnName: 'cookie', offset: { x: -0.02, y: -0.01 } },
            { name: 'Lab', respawnName: 'lab', offset: { x: -0.03, y: 0 } },
            { name: 'Landing', respawnName: 'landing', offset: { x: 0.02, y: 0 } },
            { name: 'Projects', respawnName: 'projects', offset: { x: 0, y: -0.02 } },
            { name: 'Social', respawnName: 'social', offset: { x: -0.01, y: -0.04 } },
            { name: 'Time Machine', respawnName: 'timeMachine', offset: { x: 0, y: 0 } },
        ]

        this.locations.elements = []

        for(const item of this.locations.items)
        {
            const respawn = this.game.respawns.getByName(item.respawnName)
            const mapPosition = this.worldToMap(respawn.position)

            const html = /* html */`
                <div class="pin"></div>
                <div class="name-container">
                    <div class="name">${item.name}</div>
                </div>
            `

            const element = document.createElement('div')
            element.classList.add('location')
            element.dataset.respawnName = item.respawnName
            element.innerHTML = html
            element.style.left = `${(mapPosition.x + item.offset.x)* 100}%`
            element.style.top = `${(mapPosition.y + item.offset.y)* 100}%`
            element.style.zIndex = Math.round(mapPosition.y * 1000)
            
            this.element.append(element)

            this.locations.elements.push({
                element,
                respawnName: item.respawnName,
                name: item.name,
                worldPosition: respawn.position.clone()
            })

            element.addEventListener('click', () =>
            {
                this.startNavigation(item.respawnName, item.name)
            })
        }
    }

    startNavigation(respawnName, displayName)
    {
        const respawn = this.game.respawns.getByName(respawnName)
        if(!respawn)
            return

        this.game.navigation.setTarget(respawnName)

        this.game.notifications.show({
            message: `Navigating to: ${displayName}`,
            type: 'info'
        })

        this.game.modals.close()
    }

    setPlayer()
    {
        this.player = {}
        this.player.element = this.element.querySelector('.js-player')
        this.player.roundedPosition = { x: 0, y: 0 }
    }

    setTexture()
    {
        this.texture = {}
        this.texture.element = this.element.querySelector('.js-texture')
        this.texture.previousUrl = null

        this.texture.element.addEventListener('load', () =>
        {
            this.texture.element.classList.add('is-visible')
        })
        
        this.texture.update = () =>
        {
            const url = this.game.dayCycles.intervalEvents.get('night').inInterval ? 'ui/map/map-night.webp' : 'ui/map/map-day.webp'

            if(url !== this.texture.previousUrl)
            {
                this.texture.element.classList.remove('is-visible')
                this.texture.previousUrl = url
                this.texture.element.src = url
            }
        }
    }

    setNavigationTarget()
    {
        this.navigationTarget = {}
        this.navigationTarget.element = this.element.querySelector('.js-navigation-target')
        this.navigationTarget.pathElement = this.element.querySelector('.js-navigation-path')
        this.navigationTarget.pathLine = this.navigationTarget.pathElement.querySelector('.path-line')
        this.navigationTarget.active = false
        this.navigationTarget.position = null
        this.navigationTarget.respawnName = null
    }

    setNavigationEvents()
    {
        this.game.navigation.events.on('start', ({ target }) =>
        {
            this.navigationTarget.active = true
            this.navigationTarget.respawnName = target.name
            this.navigationTarget.position = target.position.clone()

            this.updateLocationHighlight()
        })

        this.game.navigation.events.on('arrived', () =>
        {
            this.navigationTarget.active = false
            this.navigationTarget.respawnName = null
            this.navigationTarget.position = null

            this.updateLocationHighlight()
        })

        this.game.navigation.events.on('cancel', () =>
        {
            this.navigationTarget.active = false
            this.navigationTarget.respawnName = null
            this.navigationTarget.position = null

            this.updateLocationHighlight()
        })

        this.game.navigation.events.on('blocked', () =>
        {
            this.game.notifications.show({
                message: 'Navigation blocked. Unable to reach destination.',
                type: 'warning'
            })
        })

        this.game.navigation.events.on('stuck', () =>
        {
            this.game.notifications.show({
                message: 'Detected stuck, trying to recover...',
                type: 'warning'
            })
        })

        this.game.navigation.events.on('recovered', () =>
        {
            this.game.notifications.show({
                message: 'Successfully recovered!',
                type: 'success'
            })
        })
    }

    updateLocationHighlight()
    {
        for(const item of this.locations.elements)
        {
            if(item.respawnName === this.navigationTarget.respawnName)
            {
                item.element.classList.add('is-navigation-target')
            }
            else
            {
                item.element.classList.remove('is-navigation-target')
            }
        }
    }

    updateNavigationUI()
    {
        if(!this.navigationTarget.active || !this.navigationTarget.position)
        {
            this.navigationTarget.element.style.display = 'none'
            this.navigationTarget.pathElement.style.display = 'none'
            return
        }

        const targetMapPos = this.worldToMap(this.navigationTarget.position)
        const playerMapPos = this.worldToMap(this.game.player.position)

        this.navigationTarget.element.style.display = 'block'
        this.navigationTarget.element.style.left = `${targetMapPos.x * 100}%`
        this.navigationTarget.element.style.top = `${targetMapPos.y * 100}%`
        this.navigationTarget.element.style.zIndex = Math.round(targetMapPos.y * 1000) + 1

        this.navigationTarget.pathElement.style.display = 'block'
        this.navigationTarget.pathLine.setAttribute('x1', playerMapPos.x * 100)
        this.navigationTarget.pathLine.setAttribute('y1', playerMapPos.y * 100)
        this.navigationTarget.pathLine.setAttribute('x2', targetMapPos.x * 100)
        this.navigationTarget.pathLine.setAttribute('y2', targetMapPos.y * 100)
    }

    setTrigger()
    {
        const element = this.game.domElement.querySelector('.js-map-trigger')
        
        element.addEventListener('click', (event) =>
        {
            this.game.modals.open('map')
        })
        element.addEventListener('keydown', (event) =>
        {
            event.preventDefault()
        })
    }

    setInputs()
    {
        this.game.inputs.addActions([
            { name: 'map', categories: [ 'modal', 'menu', 'wandering' ], keys: [ 'Keyboard.m', 'Keyboard.KeyM' ] },
        ])
        this.game.inputs.events.on('map', (action) =>
        {
            if(action.active)
            {
                if(!this.modal.isOpen)
                    this.game.modals.open('map')
                else
                    this.game.modals.close()
            }
        })
    }

    worldToMap(coordinates)
    {
        let x = coordinates.x
        let y = typeof coordinates.z !== 'undefined' ? coordinates.z : coordinates.y

        x /= this.game.terrain.size
        y /= this.game.terrain.size

        x += 0.5
        y += 0.5

        x = clamp(x, 0, 1)
        y = clamp(y, 0, 1)

        return { x, y }
    }

    update()
    {
        if(!this.modal.isOpen)
            return

        const playerRoundedX = Math.round(this.game.player.position.x)
        const playerRoundedY = Math.round(this.game.player.position.z)

        if(playerRoundedX !== this.player.roundedPosition.x || playerRoundedY !== this.player.roundedPosition.y)
        {
            this.player.roundedPosition.x = playerRoundedX
            this.player.roundedPosition.y = playerRoundedY

            const playerCoordinates = this.worldToMap(this.player.roundedPosition)
            const x = Math.round(playerCoordinates.x * 1000) / 10
            const y = Math.round(playerCoordinates.y * 1000) / 10

            this.player.element.style.left = `${x}%`
            this.player.element.style.top = `${y}%`
            this.player.element.style.transform = `rotate(${-this.game.physicalVehicle.yRotation}rad)`

            this.updateNavigationUI()
        }
    }
}
