<?php

declare(strict_types=1);

namespace Drupal\atio\EventSubscriber;

use Drupal\search_api_solr\Event\PreQueryEvent;
use Drupal\search_api_solr\Event\SearchApiSolrEvents;
use Drupal\search_api_solr\SolrBackendInterface;
use Psr\Log\LoggerInterface;
use Solarium\QueryType\Select\Query\Query;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * Lets source-record claim filters also match the innovations derived from them.
 *
 * Claim facets filter on fields only source records carry (claim_facet and the
 * per-property claim_* fields). Each positive claim filter is widened to "the
 * item matches, OR a source record it is derived from matches": a Solr join
 * from the source record's nid to the innovation's atio_derived_from, both in
 * the same index. Facet counts are unchanged and keep counting source records,
 * since innovations carry no claim values of their own.
 *
 * Negative filters ("not this value") are left alone: joined, they would mean
 * "derived from some record without the value", which is not the same thing.
 */
final class ClaimFacetJoinSubscriber implements EventSubscriberInterface {

  /**
   * Prefix of the request parameter holding a join's subquery.
   *
   * Also marks a filter as rewritten: PRE_QUERY can fire twice for one search
   * (see search_api_arbitrary_facet's FacetsConvertsSearchApiAlter), and a
   * second pass must not wrap the join again.
   */
  private const PARAM = 'atio_join_';

  public function __construct(
    private readonly LoggerInterface $logger,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents(): array {
    return [SearchApiSolrEvents::PRE_QUERY => 'onPreQuery'];
  }

  /**
   * Rewrites the claim filters of a search on an index that has claim fields.
   */
  public function onPreQuery(PreQueryEvent $event): void {
    $index = $event->getSearchApiQuery()->getIndex();
    $backend = $index->getServerInstance()?->getBackend();
    if (!$backend instanceof SolrBackendInterface) {
      return;
    }
    // Search API field id => Solr field name, so nothing here depends on
    // search_api_solr's naming prefixes (sm_, its_, itm_...).
    $names = $backend->getSolrFieldNames($index);
    $claimFields = array_values(array_filter($names, fn(string $id): bool => str_starts_with($id, 'claim_'), ARRAY_FILTER_USE_KEY));
    if (!$claimFields) {
      return;
    }
    if (!isset($names['nid'], $names['atio_derived_from'])) {
      // Degrade to the old behaviour (source records only) rather than fail.
      $this->logger->warning('Index @index has claim fields but does not index nid and atio_derived_from: claim filters will not match innovations.', ['@index' => $index->id()]);
      return;
    }
    $this->rewrite($event->getSolariumQuery(), $claimFields, $names['nid'], $names['atio_derived_from']);
  }

  /**
   * Widens every positive claim filter query with the join.
   *
   * Public so the unit test can run it on a plain Solarium query.
   *
   * @param \Solarium\QueryType\Select\Query\Query $query
   *   The Solarium select query.
   * @param string[] $claimFields
   *   Solr names of the claim fields.
   * @param string $from
   *   Solr name of the source record's id field (nid).
   * @param string $to
   *   Solr name of the innovation's atio_derived_from field.
   */
  public function rewrite(Query $query, array $claimFields, string $from, string $to): void {
    $onClaimField = '/(?<![\w])(' . implode('|', array_map(fn(string $f): string => preg_quote($f, '/'), $claimFields)) . '):/';
    foreach ($query->getFilterQueries() as $filter) {
      $q = $filter->getQuery();
      if (str_contains($q, '$' . self::PARAM) || !preg_match($onClaimField, $q) || preg_match('/^\s*\(?\s*(\*:\*\s+)?-/', $q)) {
        continue;
      }
      // The subquery travels as its own request parameter (v=$param), so its
      // quotes and escapes need no second level of escaping.
      $param = self::PARAM . substr(md5($q), 0, 12);
      $query->addParam($param, $q);
      $filter->setQuery("($q) OR _query_:\"{!join from=$from to=$to v=\$$param}\"");
    }
  }

}