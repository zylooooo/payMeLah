import type { Category } from './categories'

/** Words and two-word phrases, singular (a trailing "s" is tried without it). "Other" is never suggested. */
const WORDS: Record<Exclude<Category, 'other'>, string> = {
  food_and_drink:
    'food, meal, breakfast, brunch, lunch, dinner, supper, snack, dessert, drink, coffee, kopi, tea, teh, milo, bubble tea, milk tea, boba, beer, wine, cocktail, ' +
    'rice, chicken rice, noodle, ramen, sushi, pizza, burger, steak, pasta, bbq, hotpot, hot pot, steamboat, satay, laksa, prata, roti, nasi lemak, bak kut, char kway, ' +
    'mala, zi char, dim sum, dumpling, seafood, ice cream, cake, bakery, hawker, cafe, restaurant, bar, starbucks, mcdonald, macs, kfc, grabfood, foodpanda, deliveroo',
  groceries: 'grocery, groceries, supermarket, ntuc, fairprice, cold storage, sheng siong, giant, don don, egg, milk, vegetable, veggie, fruit',
  transport:
    'transport, grab, gojek, tada, uber, didi, taxi, cab, bus, mrt, train, metro, subway, ferry, flight, airport, airline, petrol, parking, toll, erp, ez link, car rental, scooter, bike',
  accommodation: 'accommodation, hotel, hostel, airbnb, agoda, villa, resort, homestay, chalet, apartment',
  entertainment: 'movie, cinema, netflix, spotify, concert, karaoke, ktv, game, arcade, bowling, museum, zoo, aquarium, theme park, escape room, tour, show',
  shopping: 'shopping, uniqlo, shopee, lazada, taobao, amazon, ikea, daiso, clothes, shirt, shoe, bag, souvenir, gift, present',
  utilities: 'utility, utilities, electricity, water bill, gas bill, phone bill, power bill, wifi, internet, broadband, sim, sim card, esim, rent, laundry',
  health: 'doctor, clinic, dentist, hospital, medicine, pharmacy, panadol, guardian, watsons, gym, massage, spa',
}
const LOOKUP = new Map(
  Object.entries(WORDS).flatMap(([category, words]) => words.split(', ').map((w) => [w, category as Category] as const)),
)
const find = (word: string) => LOOKUP.get(word) ?? (word.endsWith('s') ? LOOKUP.get(word.slice(0, -1)) : undefined)

// What comes after these says where, why or what else: "Taxi to dinner" is a taxi.
const BREAK = /[,;:/&+()\n-]|\b(?:to|from|at|in|on|for|with|after|before|and)\b/

/** A category guessed from the description, or null when no word is known. */
export function suggestCategory(description: string): Category | null {
  for (const part of description.toLowerCase().replace(/['’]/g, '').split(BREAK)) {
    const words = part.match(/[\p{L}\p{N}]+/gu) ?? []
    // Last word first: in "airport lunch" the lunch is what was paid for.
    for (let i = words.length - 1; i >= 0; i--) {
      const hit = (i > 0 && find(`${words[i - 1]} ${words[i]}`)) || find(words[i])
      if (hit) return hit
    }
  }
  return null
}
